import { randomUUID } from 'node:crypto'
import type { ClaudeStartOptions, SessionInit, UserContentBlock } from '../../shared/types'
import { isRecord, type ControlPayload, type IncomingHandler } from '../claude/controlChannel'
import type { EventCallback, ExitCallback, InitCallback } from '../claude/session'
import { AcpClient, type JsonRpcParams } from './acpClient'
import { locateAgy } from './locator'
import { extractToolResult, mapAcpTool } from './tools'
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
  private seenToolCalls = new Set<string>()
  private settledToolCalls = new Set<string>()
  private incomingHandler: IncomingHandler | null = null
  private pendingPerms = new Map<string, AbortController>()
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
      onRequest: (id, method, params) => void this.handleServerRequest(id, method, params),
      onExit: (code) => {
        this.abortPendingPermissions()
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
      return
    }
    if (kind === 'tool_call') {
      const toolCallId = typeof update.toolCallId === 'string' ? update.toolCallId : ''
      if (!toolCallId || this.seenToolCalls.has(toolCallId)) return
      this.seenToolCalls.add(toolCallId)
      const mapped = mapAcpTool(update)
      this.translator.pushToolCall(toolCallId, mapped.name, mapped.input)
      return
    }
    if (kind === 'tool_call_update') {
      const toolCallId = typeof update.toolCallId === 'string' ? update.toolCallId : ''
      if (!toolCallId) return
      if (!this.seenToolCalls.has(toolCallId)) {
        this.seenToolCalls.add(toolCallId)
        const mapped = mapAcpTool(update)
        this.translator.pushToolCall(toolCallId, mapped.name, mapped.input)
      }
      const status = update.status
      if ((status === 'completed' || status === 'failed') && !this.settledToolCalls.has(toolCallId)) {
        this.settledToolCalls.add(toolCallId)
        const result = extractToolResult(update)
        this.translator.pushToolResult(toolCallId, result.content, result.isError)
      }
    }
  }

  private abortPendingPermissions(): void {
    for (const controller of this.pendingPerms.values()) controller.abort()
    this.pendingPerms.clear()
  }

  private pickOption(
    options: readonly Record<string, unknown>[],
    preferredKind: 'allow_once' | 'reject_once',
    fallbackPrefix: 'allow' | 'reject'
  ): string | null {
    const exact = options.find((o) => o.kind === preferredKind && typeof o.optionId === 'string')
    if (exact && typeof exact.optionId === 'string') return exact.optionId
    const fallback = options.find(
      (o) => typeof o.kind === 'string' && o.kind.startsWith(fallbackPrefix) && typeof o.optionId === 'string'
    )
    return fallback && typeof fallback.optionId === 'string' ? fallback.optionId : null
  }

  private async handleServerRequest(id: string | number, method: string, params: JsonRpcParams): Promise<void> {
    if (method !== 'session/request_permission') {
      this.client.replyError(id, -32601, `Method not supported: ${method}`)
      return
    }
    const rawOptions = Array.isArray(params.options) ? params.options.filter(isRecord) : []
    const rejectId = this.pickOption(rawOptions, 'reject_once', 'reject')
    const replyReject = (): void => {
      if (rejectId) this.client.reply(id, { outcome: { outcome: 'selected', optionId: rejectId } })
      else this.client.reply(id, { outcome: { outcome: 'cancelled' } })
    }

    // Never auto-allow: without an approval handler, reject safely.
    if (!this.incomingHandler) {
      replyReject()
      return
    }

    const toolCall = isRecord(params.toolCall) ? params.toolCall : {}
    const mapped = mapAcpTool(toolCall)
    const requestId = randomUUID()
    const controller = new AbortController()
    this.pendingPerms.set(requestId, controller)
    try {
      const reply = await this.incomingHandler(
        {
          subtype: 'can_use_tool',
          tool_name: mapped.name,
          input: mapped.input,
          ...(mapped.description ? { description: mapped.description } : {}),
          tool_use_id: typeof toolCall.toolCallId === 'string' ? toolCall.toolCallId : requestId,
          permission_suggestions: []
        },
        { requestId, signal: controller.signal }
      )
      if (controller.signal.aborted || !this.client.isAlive()) return
      if (reply.behavior === 'allow') {
        const allowId = this.pickOption(rawOptions, 'allow_once', 'allow')
        if (allowId) {
          this.client.reply(id, { outcome: { outcome: 'selected', optionId: allowId } })
          return
        }
      }
      replyReject()
    } catch {
      if (!controller.signal.aborted && this.client.isAlive()) replyReject()
    } finally {
      this.pendingPerms.delete(requestId)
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
      this.seenToolCalls.clear()
      this.settledToolCalls.clear()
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

  setIncomingHandler(handler: IncomingHandler | null): void {
    this.incomingHandler = handler
  }

  initInfo(): SessionInit | null {
    return this.init
  }

  /** Cancels the current turn via `session/cancel`; any open approval is settled and removed from the inbox. */
  interrupt(): void {
    this.abortPendingPermissions()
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
