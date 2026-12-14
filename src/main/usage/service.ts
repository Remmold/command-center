import { promises as fs } from 'node:fs'
import {
  GOOGLE_USAGE_PROFILE_ID,
  type AccountProfile,
  type ProfileUsage,
  type UsageGroupReading,
  type UsageWindowReading
} from '../../shared/types'
import { RefreshPlan } from './refreshPlan'
import { applyRateLimitEvent, readUsage, type RateLimitInfo } from './usageReply'
import type { ProbeReplies } from './probe'
import type { GoogleProbeResult } from './googleUsage'

const POLL_MS = 5 * 60_000
const RESULT_DEBOUNCE_MS = 5_000

export interface UsageServiceDeps {
  listProfiles: () => Promise<AccountProfile[]>
  /** The environment a CLI needs to run as the profile (repairs its links on the way). */
  envFor: (profileId: string) => Promise<Record<string, string>>
  probe: (cwd: string, env: Record<string, string>) => Promise<ProbeReplies>
  /** Optional reader for Google (`agy usage --json`), polled on the same schedule as Claude. */
  probeGoogle?: (cwd: string) => Promise<GoogleProbeResult>
  /** An empty folder the probe runs in, so no project's settings apply. */
  probeDir: string
  onChange: (all: ProfileUsage[]) => void
  now?: () => number
}

function blank(profileId: string, loggedIn: boolean): ProfileUsage {
  return { profileId, loggedIn, account: null, updatedAt: null, refreshing: false }
}

function worstWindow(groups: readonly UsageGroupReading[], key: 'fiveHour' | 'sevenDay'): UsageWindowReading | undefined {
  let best: UsageWindowReading | undefined
  for (const g of groups) {
    const w = g[key]
    if (w && (!best || w.utilization > best.utilization)) best = w
  }
  return best
}

/** Keeps every account profile's plan limits current: polled, refreshed after turns, nudged by live events. */
export class UsageService {
  private readonly plan = new RefreshPlan({ pollMs: POLL_MS, debounceMs: RESULT_DEBOUNCE_MS })
  private readonly byProfile = new Map<string, ProfileUsage>()
  private order: string[] = []
  private timer: NodeJS.Timeout | null = null
  private stopped = false
  private readonly now: () => number

  constructor(private readonly deps: UsageServiceDeps) {
    this.now = deps.now ?? Date.now
  }

  start(): void {
    void this.tick()
  }

  stop(): void {
    this.stopped = true
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
  }

  list(): ProfileUsage[] {
    const claude = this.order.map((id) => this.byProfile.get(id)).filter((u): u is ProfileUsage => u !== undefined)
    const google = this.byProfile.get(GOOGLE_USAGE_PROFILE_ID)
    return google ? [...claude, google] : claude
  }

  /** Refresh: one profile, or all of them (including Google when enabled). */
  refresh(profileId?: string): void {
    const now = this.now()
    const targets = profileId
      ? [profileId]
      : [...this.order, ...(this.deps.probeGoogle ? [GOOGLE_USAGE_PROFILE_ID] : [])]
    for (const id of targets) this.plan.requestNow(id, now)
    void this.tick()
  }

  turnEnded(profileId: string): void {
    this.plan.noteResult(profileId, this.now())
    this.schedule()
  }

  rateLimitEvent(profileId: string, info: RateLimitInfo): void {
    const prior = this.byProfile.get(profileId)
    if (!prior) return
    this.byProfile.set(profileId, { ...applyRateLimitEvent(prior, info), updatedAt: this.now() })
    this.emit()
  }

  private async tick(): Promise<void> {
    if (this.stopped) return
    let profiles: AccountProfile[]
    try {
      profiles = await this.deps.listProfiles()
    } catch (err) {
      console.error('[usage] could not list profiles', err)
      profiles = []
    }
    this.syncProfiles(profiles)
    const now = this.now()
    for (const id of this.plan.due(now)) {
      if (id === GOOGLE_USAGE_PROFILE_ID && this.deps.probeGoogle) {
        void this.fetchGoogle()
        continue
      }
      const profile = profiles.find((p) => p.id === id)
      if (profile) void this.fetch(profile)
    }
    this.schedule()
  }

  private syncProfiles(profiles: AccountProfile[]): void {
    this.order = profiles.map((p) => p.id)
    const loggedInSince: string[] = []
    for (const id of [...this.byProfile.keys()]) {
      if (id !== GOOGLE_USAGE_PROFILE_ID && !this.order.includes(id)) this.byProfile.delete(id)
    }
    for (const p of profiles) {
      const prior = this.byProfile.get(p.id)
      if (!prior) this.byProfile.set(p.id, blank(p.id, p.loggedIn))
      else if (!p.loggedIn) this.byProfile.set(p.id, blank(p.id, false))
      else if (!prior.loggedIn && prior.updatedAt === null) {
        this.byProfile.set(p.id, blank(p.id, true))
        loggedInSince.push(p.id)
      }
    }
    const planned = this.deps.probeGoogle ? [...this.order, GOOGLE_USAGE_PROFILE_ID] : this.order
    this.plan.setProfiles(planned, this.now())
    for (const id of loggedInSince) this.plan.requestNow(id, this.now())
  }

  private schedule(): void {
    if (this.stopped) return
    if (this.timer) clearTimeout(this.timer)
    this.timer = null
    const at = this.plan.wakeAt()
    if (at === null) return
    this.timer = setTimeout(() => void this.tick(), Math.max(0, at - this.now()))
  }

  private async fetch(profile: AccountProfile): Promise<void> {
    this.plan.started(profile.id, this.now())
    if (!profile.loggedIn) {
      this.byProfile.set(profile.id, blank(profile.id, false))
      this.plan.finished(profile.id)
      this.emit()
      return
    }
    this.update(profile.id, { refreshing: true })
    try {
      await fs.mkdir(this.deps.probeDir, { recursive: true })
      const env = await this.deps.envFor(profile.id)
      const { init, usage } = await this.deps.probe(this.deps.probeDir, env)
      const reading = readUsage(init, usage)
      const loggedIn = Object.keys(reading.account ?? {}).length > 0
      this.byProfile.set(profile.id, {
        profileId: profile.id,
        loggedIn,
        ...reading,
        updatedAt: this.now(),
        refreshing: false
      })
    } catch (err) {
      console.error('[usage] check failed', profile.name, (err as Error).message)
      this.update(profile.id, { refreshing: false, error: (err as Error).message })
    } finally {
      this.plan.finished(profile.id)
      this.emit()
      this.schedule()
    }
  }

  private async fetchGoogle(): Promise<void> {
    if (!this.deps.probeGoogle) return
    this.plan.started(GOOGLE_USAGE_PROFILE_ID, this.now())
    const hadPrior = this.byProfile.has(GOOGLE_USAGE_PROFILE_ID)
    if (hadPrior) this.update(GOOGLE_USAGE_PROFILE_ID, { refreshing: true })
    let changed = false
    try {
      await fs.mkdir(this.deps.probeDir, { recursive: true })
      const res = await this.deps.probeGoogle(this.deps.probeDir)
      if (res.kind === 'unavailable') {
        if (this.byProfile.delete(GOOGLE_USAGE_PROFILE_ID)) changed = true
      } else {
        const fiveHour = worstWindow(res.groups, 'fiveHour')
        const sevenDay = worstWindow(res.groups, 'sevenDay')
        this.byProfile.set(GOOGLE_USAGE_PROFILE_ID, {
          profileId: GOOGLE_USAGE_PROFILE_ID,
          provider: 'google',
          loggedIn: true,
          account: null,
          ...(fiveHour ? { fiveHour } : {}),
          ...(sevenDay ? { sevenDay } : {}),
          groups: res.groups,
          updatedAt: this.now(),
          refreshing: false
        })
        changed = true
      }
    } catch (err) {
      console.error('[usage] google check failed', (err as Error).message)
      if (this.byProfile.has(GOOGLE_USAGE_PROFILE_ID)) {
        this.update(GOOGLE_USAGE_PROFILE_ID, { refreshing: false, error: (err as Error).message })
      }
    } finally {
      this.plan.finished(GOOGLE_USAGE_PROFILE_ID)
      if (changed) this.emit()
      this.schedule()
    }
  }

  private update(profileId: string, patch: Partial<ProfileUsage>): void {
    const prior = this.byProfile.get(profileId)
    if (!prior) return
    this.byProfile.set(profileId, { ...prior, ...patch })
    this.emit()
  }

  private emit(): void {
    this.deps.onChange(this.list())
  }
}
