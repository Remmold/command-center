import type { ClaudeStartOptions, SessionInit, UserContentBlock } from '../../shared/types'
import type { ControlPayload, IncomingHandler } from '../claude/controlChannel'
import type { EventCallback, ExitCallback, InitCallback } from '../claude/session'
import { AcpClient, type JsonRpcParams } from './acpClient'
import { locateAgy } from './locator'
import { AcpTurnTranslator, formatAgyError, parseAcpInit } from './translate'

export interface GoogleSessionOptions extends ClaudeStartOptions {
  onEvent: EventCallback
  onExit: ExitCallback
  onInit: InitCallback
}

/** One hosted Google session backed by `agy acp`, emitting Claude-shaped events (ADR 0013). */
export class GoogleSession {
  readonly paneId: string
  readonly cwd: string
  private readonly client: AcpClient
  private readonly onEvent: EventCallback
  private init: SessionInit | null = null
  private sessionId: string | null = null
  private currentModel = ''
  private sessionTitle: string | null = null
  private translator: AcpTurnTranslator | null = null
  private turnActive = false
  private promptQueue: Promise<void>
  private readonly handshake: Promise<boolean>

  constructor(options: GoogleSessionOptions) {
    this.paneId = options.paneId
    this.cwd = options.cwd
    this.onEvent = options.onEvent

    const launch = locateAgy()
    this.client = new AcpClient({
      launch,
      cwd: options.cwd,
      onNotification: (method, params) => this.handleNotification(method, params),
      onExit: (code) => {
        console.log('[agy] exit', { paneId: this.paneId, code })
        options.onExit(this.paneId, code)
      },
      onStderr: (chunk) => {
        console.error('[agy:stderr]', this.paneId, chunk)
      }
    })

    this.handshake = this.startHandshake(options.onInit)
    this.promptQueue = this.handshake.then(() => undefined)
  }

  private async startHandshake(onInit: InitCallback): Promise<boolean> {
    try {
      await this.client.request('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } }
      })
      const created = await this.client.request('session/new', {
        cwd: this.cwd,
        mcpServers: []
      })
      const parsed = parseAcpInit(created)
      this.sessionId = parsed.sessionId
      this.currentModel = parsed.modelId
      this.init = parsed.init
      onInit(this.paneId, parsed.init)
      this.onEvent(this.paneId, {
        type: 'system',
        subtype: 'init',
        session_id: parsed.sessionId,
        cwd: this.cwd,
        model: parsed.modelId,
        permissionMode: parsed.permissionMode,
        slash_commands: [],
        mcp_servers: []
      })
      return true
    } catch (err) {
      if (!this.client.isAlive()) return false
      this.onEvent(this.paneId, {
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        result: formatAgyError(err),
        num_turns: 0
      })
      void this.client.kill()
      return false
    }
  }

  private handleNotification(method: string, params: JsonRpcParams): void {
    if (method !== 'session/update') return
    const update = params.update as Record<string, unknown> | undefined
    if (!update) return
    const kind = update.sessionUpdate
    if (kind === 'session_info_update' && typeof update.title === 'string') {
      this.sessionTitle = update.title
      return
    }
    if (!this.translator) return
    if (kind === 'agent_thought_chunk') {
      const content = update.content as { type?: string; text?: string } | undefined
      if (content?.type === 'text' && typeof content.text === 'string') {
        this.translator.pushThought(content.text)
      }
      return
    }
    if (kind === 'agent_message_chunk') {
      const content = update.content as { type?: string; text?: string } | undefined
      if (content?.type === 'text' && typeof content.text === 'string') {
        this.translator.pushText(content.text)
      }
    }
  }

  send(content: UserContentBlock[], _uuid: string): void {
    if (!this.client.isAlive() || !Array.isArray(content) || content.length === 0) return
    this.promptQueue = this.promptQueue.then(async () => {
      const ready = await this.handshake
      if (!ready || !this.client.isAlive() || !this.sessionId) return
      const prompt = content
        .filter((b): b is { type: 'text'; text: string } => b.type === 'text')
        .map((b) => ({ type: 'text', text: b.text }))
      if (prompt.length === 0) return

      const startedAt = Date.now()
      const translator = new AcpTurnTranslator(this.sessionId, this.currentModel, (ev) =>
        this.onEvent(this.paneId, ev)
      )
      this.translator = translator
      this.turnActive = true
      try {
        const res = await this.client.request('session/prompt', {
          sessionId: this.sessionId,
          prompt
        })
        const stopReason = typeof res.stopReason === 'string' ? res.stopReason : 'end_turn'
        translator.finishTurn(stopReason, Date.now() - startedAt)
      } catch (err) {
        if (this.client.isAlive()) {
          translator.failTurn(err, Date.now() - startedAt)
        }
      } finally {
        if (this.translator === translator) this.translator = null
        this.turnActive = false
      }
    })
  }

  async request(subtype: string, fields: ControlPayload = {}): Promise<ControlPayload> {
    if (!this.client.isAlive()) throw new Error('agy process is not running')
    if (subtype === 'interrupt') {
      this.interrupt()
      return { still_queued: [] }
    }
    if (subtype === 'generate_session_title') {
      const description = typeof fields.description === 'string' ? fields.description : ''
      const fallback = description.trim().split(/\s+/).slice(0, 5).join(' ')
      return { title: this.sessionTitle || fallback || 'New session' }
    }
    throw new Error(`Not supported in Google sessions: ${subtype}`)
  }

  setIncomingHandler(_handler: IncomingHandler | null): void {
    // Wired to session/request_permission in ticket 03.
  }

  initInfo(): SessionInit | null {
    return this.init
  }

  /** Cancels the current turn via `session/cancel`; the process stays alive for the next prompt. */
  interrupt(): void {
    if (!this.client.isAlive() || !this.sessionId || !this.turnActive) return
    this.client.notify('session/cancel', { sessionId: this.sessionId })
  }

  kill(): Promise<void> {
    return this.client.kill()
  }

  isAlive(): boolean {
    return this.client.isAlive()
  }
}
