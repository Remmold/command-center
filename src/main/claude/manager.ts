import {
  DEFAULT_PROFILE_ID,
  DEFAULT_PROVIDER,
  GOOGLE_USAGE_PROFILE_ID,
  type ClaudeStartOptions,
  type ControlResult,
  type SessionProvider,
  type UserContentBlock,
  type SessionInit
} from '../../shared/types'
import { GoogleSession } from '../agy/session'
import { ClaudeSession } from './session'
import type { ControlPayload, IncomingHandler } from './controlChannel'

interface HostedSession {
  send(content: UserContentBlock[], uuid: string): void
  request(subtype: string, fields?: ControlPayload): Promise<ControlPayload>
  setIncomingHandler(handler: IncomingHandler | null): void
  initInfo(): SessionInit | null
  interrupt(): void
  kill(): Promise<void>
  isAlive(): boolean
}

type EventCallback = (paneId: string, event: unknown) => void
type ExitCallback = (paneId: string, code: number | null) => void
type SpawnCallback = (paneId: string, cwd: string) => void
type SendCallback = (paneId: string, uuid: string) => void
type InitCallback = (paneId: string, init: SessionInit) => void

export interface StartOptions extends ClaudeStartOptions {
  profileEnv?: Record<string, string>
  profileId?: string
  /** The app's own restrictions for the process; never taken from the renderer. */
  extraArgs?: readonly string[]
  /** Extra instructions appended to a Google session's system prompt. */
  systemPromptAppend?: string
  /** The resumed session came from another machine, so Remote Control is not turned on at start. */
  teleported?: boolean
}

/** Builds the handler for requests the CLI sends on a pane, e.g. `can_use_tool`. */
export type IncomingHandlerFactory = (paneId: string) => IncomingHandler

class ClaudeManager {
  private sessions = new Map<string, HostedSession>()
  private profileIds = new Map<string, string>()
  private providers = new Map<string, SessionProvider>()
  private eventListeners: EventCallback[] = []
  private exitListeners: ExitCallback[] = []
  private spawnListeners: SpawnCallback[] = []
  private sendListeners: SendCallback[] = []
  private initListeners: InitCallback[] = []
  private incomingFactory: IncomingHandlerFactory | null = null
  private pendingKills = new Set<Promise<void>>()

  start(options: StartOptions): { ok: boolean; error?: string } {
    const { paneId, cwd, profileId = DEFAULT_PROFILE_ID, provider = DEFAULT_PROVIDER } = options
    const existing = this.sessions.get(paneId)
    if (existing && existing.isAlive()) return { ok: true }
    try {
      const callbacks = {
        onEvent: (id: string, event: unknown) => {
          for (const cb of this.eventListeners) cb(id, event)
        },
        onInit: (id: string, init: SessionInit) => {
          if (this.sessions.get(id) !== session) return
          for (const cb of this.initListeners) cb(id, init)
        },
        onExit: (id: string, code: number | null) => {
          // A stopped process can exit after a new one took its pane; that exit is stale.
          const current = this.sessions.get(id)
          if (current && current !== session) return
          this.sessions.delete(id)
          for (const cb of this.exitListeners) cb(id, code)
        }
      }
      const session: HostedSession =
        provider === 'google'
          ? new GoogleSession({
              paneId,
              cwd,
              provider,
              model: options.model,
              effort: options.effort,
              thinking: options.thinking,
              resumeSessionId: options.resumeSessionId,
              permissionMode: options.permissionMode,
              systemPromptAppend: options.systemPromptAppend,
              ...callbacks
            })
          : new ClaudeSession({
              paneId,
              cwd,
              model: options.model,
              effort: options.effort,
              thinking: options.thinking,
              allowBypass: options.allowBypass,
              promptSuggestions: options.promptSuggestions,
              resumeSessionId: options.resumeSessionId,
              permissionMode: options.permissionMode,
              addDirs: options.addDirs,
              profileEnv: options.profileEnv,
              extraArgs: options.extraArgs,
              teleported: options.teleported,
              ...callbacks
            })
      if (this.incomingFactory) session.setIncomingHandler(this.incomingFactory(paneId))
      this.sessions.set(paneId, session)
      this.profileIds.set(paneId, provider === 'google' ? GOOGLE_USAGE_PROFILE_ID : profileId)
      this.providers.set(paneId, provider)
      for (const cb of this.spawnListeners) cb(paneId, cwd)
      return { ok: true }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  /** The account profile the pane's latest process was started on. */
  profileOf(paneId: string): string {
    return this.profileIds.get(paneId) ?? DEFAULT_PROFILE_ID
  }

  /** The provider the pane's latest process was started on. */
  providerOf(paneId: string): SessionProvider {
    return this.providers.get(paneId) ?? DEFAULT_PROVIDER
  }

  isAlive(paneId: string): boolean {
    return this.sessions.get(paneId)?.isAlive() ?? false
  }

  /** The pane's `initialize` data, or null before the handshake replied. */
  initOf(paneId: string): SessionInit | null {
    return this.sessions.get(paneId)?.initInfo() ?? null
  }

  async control(paneId: string, subtype: string, fields: ControlPayload = {}): Promise<ControlResult> {
    const session = this.sessions.get(paneId)
    if (!session?.isAlive()) return { ok: false, error: 'claude process is not running' }
    try {
      return { ok: true, response: await session.request(subtype, fields) }
    } catch (err) {
      return { ok: false, error: (err as Error).message }
    }
  }

  /** Applies to sessions started from now on. */
  setIncomingHandlerFactory(factory: IncomingHandlerFactory | null): void {
    this.incomingFactory = factory
  }

  send(
    paneId: string,
    content: UserContentBlock[],
    uuid: string
  ): void {
    const session = this.sessions.get(paneId)
    if (!session?.isAlive()) return
    session.send(content, uuid)
    for (const cb of this.sendListeners) cb(paneId, uuid)
  }

  interrupt(paneId: string): void {
    this.sessions.get(paneId)?.interrupt()
  }

  stop(paneId: string): void {
    const s = this.sessions.get(paneId)
    if (!s) return
    const killed = s.kill()
    this.pendingKills.add(killed)
    void killed.finally(() => this.pendingKills.delete(killed))
    this.sessions.delete(paneId)
  }

  /** Resolves once every session's process, including ones stopped earlier, is gone. */
  stopAll(): Promise<void> {
    for (const id of Array.from(this.sessions.keys())) this.stop(id)
    return Promise.all(this.pendingKills).then(() => undefined)
  }

  onEvent(cb: EventCallback): () => void {
    this.eventListeners.push(cb)
    return () => {
      this.eventListeners = this.eventListeners.filter((c) => c !== cb)
    }
  }

  onInit(cb: InitCallback): () => void {
    this.initListeners.push(cb)
    return () => {
      this.initListeners = this.initListeners.filter((c) => c !== cb)
    }
  }

  onSpawn(cb: SpawnCallback): () => void {
    this.spawnListeners.push(cb)
    return () => {
      this.spawnListeners = this.spawnListeners.filter((c) => c !== cb)
    }
  }

  onSend(cb: SendCallback): () => void {
    this.sendListeners.push(cb)
    return () => {
      this.sendListeners = this.sendListeners.filter((c) => c !== cb)
    }
  }

  onExit(cb: ExitCallback): () => void {
    this.exitListeners.push(cb)
    return () => {
      this.exitListeners = this.exitListeners.filter((c) => c !== cb)
    }
  }
}

export const claudeManager = new ClaudeManager()
