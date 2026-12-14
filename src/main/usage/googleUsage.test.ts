import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GOOGLE_USAGE_PROFILE_ID, type AccountProfile, type ProfileUsage } from '../../shared/types'
import { parseGoogleUsage, probeGoogleUsage, type GoogleProbeResult } from './googleUsage'
import { UsageService } from './service'

const FIXTURE = join(__dirname, '..', 'agy', 'fixtures', 'usage-reply.json')
const FAKE_AGY = join(__dirname, '..', '..', '..', 'tools', 'fake-agy', 'fake-agy.mjs')

describe('parseGoogleUsage', () => {
  it('parses the recorded agy usage --json fixture with percent used and optional reset times', () => {
    const raw = readFileSync(FIXTURE, 'utf-8')
    const groups = parseGoogleUsage(raw)
    expect(groups).toHaveLength(2)

    expect(groups[0]).toEqual({
      name: 'Gemini Models',
      description:
        'Models within this group: Gemini 4 Neon, Gemini 4 Carbon, Gemini 4 Hydrogen, Orchestrator (Neon), Orchestrator (Carbon), Orchestrator (Argon)',
      fiveHour: { utilization: 0, resetsAt: Date.parse('2026-12-14T23:46:31Z') },
      sevenDay: { utilization: 0, resetsAt: Date.parse('2026-12-21T18:46:31Z') }
    })

    expect(groups[1]).toEqual({
      name: 'Claude and GPT models',
      description: 'Models within this group: Claude Opus 5.5, Claude Sonnet 5.5',
      fiveHour: { utilization: 0, resetsAt: null },
      sevenDay: { utilization: 0, resetsAt: null }
    })
  })

  it('computes percent used as (1 - remaining_fraction) * 100 and leaves missing reset times null', () => {
    const groups = parseGoogleUsage(
      JSON.stringify({
        command: {
          name: 'usage',
          data: {
            groups: [
              {
                name: 'Gemini Models',
                buckets: [
                  { window: '5h', remaining_fraction: 0.72, reset_time: '2026-12-15T01:00:00Z' },
                  { window: 'weekly', remaining_fraction: 0.35 }
                ]
              }
            ]
          }
        }
      })
    )
    expect(groups).toEqual([
      {
        name: 'Gemini Models',
        fiveHour: { utilization: 28, resetsAt: Date.parse('2026-12-15T01:00:00Z') },
        sevenDay: { utilization: 65, resetsAt: null }
      }
    ])
  })

  it('throws on malformed JSON or missing groups', () => {
    expect(() => parseGoogleUsage('not-json')).toThrow()
    expect(() => parseGoogleUsage(JSON.stringify({ status: 'SUCCESS' }))).toThrow()
  })
})

describe('probeGoogleUsage with fake-agy', () => {
  let dir: string
  const savedEnv = { ...process.env }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'cc-google-usage-'))
    process.env.CC_AGY_BIN = FAKE_AGY
    delete process.env.FAKE_AGY_SCRIPT
    delete process.env.FAKE_AGY_SIGNED_OUT
  })

  afterEach(() => {
    process.env = { ...savedEnv }
    rmSync(dir, { recursive: true, force: true })
  })

  it('reads groups when agy is installed and signed in', async () => {
    const res = await probeGoogleUsage(dir)
    expect(res.kind).toBe('ok')
    if (res.kind === 'ok') {
      expect(res.groups.map((g) => g.name)).toEqual(['Gemini Models', 'Claude and GPT models'])
    }
  })

  it('returns unavailable without error when agy is signed out or missing', async () => {
    process.env.FAKE_AGY_SIGNED_OUT = '1'
    expect(await probeGoogleUsage(dir)).toEqual({ kind: 'unavailable' })

    delete process.env.FAKE_AGY_SIGNED_OUT
    delete process.env.CC_AGY_BIN
    process.env.LOCALAPPDATA = join(dir, 'none')
    process.env.PATH = ''
    expect(await probeGoogleUsage(dir)).toEqual({ kind: 'unavailable' })
  })

  it('throws on malformed output so the service can keep the last reading and mark it', async () => {
    const script = join(dir, 'bad.json')
    writeFileSync(script, JSON.stringify({ usage: '{not valid json' }))
    process.env.FAKE_AGY_SCRIPT = script
    await expect(probeGoogleUsage(dir)).rejects.toThrow()
  })
})

describe('UsageService with Google usage', () => {
  const claudeProfile: AccountProfile = {
    id: 'default',
    name: 'Personal',
    configDir: 'C:/p/default',
    loggedIn: true,
    adopted: false
  }
  const claudeProbe = async () => ({
    init: { account: { email: 'me@example.com', subscriptionType: 'max' } },
    usage: { rate_limits: { five_hour: { utilization: 20, resets_at: '2026-12-14T23:00:00Z' } } }
  })

  it('leaves out Google with no error noise when agy is missing or signed out, keeping Claude usage unchanged', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cc-usage-svc-'))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    const snapshots: ProfileUsage[][] = []
    const svc = new UsageService({
      listProfiles: async () => [claudeProfile],
      envFor: async () => ({}),
      probe: claudeProbe,
      probeGoogle: async () => ({ kind: 'unavailable' }),
      probeDir: dir,
      onChange: (all) => snapshots.push(all),
      now: () => 1_000_000
    })
    try {
      svc.start()
      await expect.poll(() => svc.list().some((u) => u.profileId === 'default' && u.updatedAt !== null)).toBe(true)
      expect(svc.list().map((u) => u.profileId)).toEqual(['default'])
      expect(svc.list()[0].fiveHour?.utilization).toBe(20)
      expect(errSpy).not.toHaveBeenCalled()
    } finally {
      svc.stop()
      errSpy.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('refreshes Google usage on the same schedule and Refresh call, and keeps the last reading marked on a malformed reply', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cc-usage-svc2-'))
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
    let time = 1_000_000
    let googleCall = 0
    const probeGoogle = async (): Promise<GoogleProbeResult> => {
      googleCall++
      if (googleCall === 1) {
        return {
          kind: 'ok',
          groups: [
            {
              name: 'Gemini Models',
              fiveHour: { utilization: 15, resetsAt: time + 3_600_000 },
              sevenDay: { utilization: 40, resetsAt: time + 86_400_000 }
            },
            {
              name: 'Claude and GPT models',
              fiveHour: { utilization: 5, resetsAt: null },
              sevenDay: { utilization: 10, resetsAt: null }
            }
          ]
        }
      }
      throw new Error('malformed agy usage reply')
    }
    const svc = new UsageService({
      listProfiles: async () => [claudeProfile],
      envFor: async () => ({}),
      probe: claudeProbe,
      probeGoogle,
      probeDir: dir,
      onChange: () => {},
      now: () => time
    })
    try {
      svc.start()
      await expect
        .poll(() => svc.list().some((u) => u.profileId === GOOGLE_USAGE_PROFILE_ID && u.updatedAt !== null))
        .toBe(true)

      const first = svc.list().find((u) => u.profileId === GOOGLE_USAGE_PROFILE_ID)!
      expect(first.groups).toHaveLength(2)
      expect(first.groups?.[0].fiveHour?.utilization).toBe(15)
      expect(first.error).toBeUndefined()

      // Refresh triggers a malformed reply: keeps last reading and marks error.
      time += 10_000
      svc.refresh(GOOGLE_USAGE_PROFILE_ID)
      await expect
        .poll(() => svc.list().find((u) => u.profileId === GOOGLE_USAGE_PROFILE_ID)?.error)
        .toContain('malformed')

      const afterBad = svc.list().find((u) => u.profileId === GOOGLE_USAGE_PROFILE_ID)!
      expect(afterBad.updatedAt).toBe(1_000_000)
      expect(afterBad.groups).toHaveLength(2)
      expect(afterBad.groups?.[0].fiveHour?.utilization).toBe(15)
    } finally {
      svc.stop()
      errSpy.mockRestore()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
