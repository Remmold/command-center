import { randomUUID } from 'node:crypto'
import type { ClaudeStartOptions, SessionInit, UserContentBlock } from '../../shared/types'
import { isRecord, type ControlPayload, type IncomingHandler } from '../claude/controlChannel'
import type { EventCallback, ExitCallback, InitCallback } from '../claude/session'
import { AcpClient, type JsonRpcParams } from './acpClient'
import { locateAgy } from './locator'
import { extractToolResult, mapAcpTool } from './tools'
import {
  AcpTurnTranslator,
  formatAgyError,
  formatAgyResumeError,
  fromAcpMode,
  parseAcpInit,
  toAcpMode,
  toAcpPromptBlocks
} from './translate'

export interface GoogleSessionOptions extends ClaudeStartOptions {
  /** Extra instructions appended to agy's system prompt via `_meta.antigravity.systemPrompt.append`. */
  systemPromptAppend?: string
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
  private currentModelValue = ''
  private currentEffort: string | undefined = undefined
  private currentMode = 'default'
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

    this.handshake = this.startHandshake(options)
    this.promptQueue = this.handshake.then(() => undefined)
  }

  private syncConfigOptions(rawOptions: unknown): void {
    if (!Array.isArray(rawOptions)) return
    for (const opt of rawOptions) {
      if (!isRecord(opt) || typeof opt.id !== 'string' || typeof opt.currentValue !== 'string') continue
      if (opt.id === 'model') this.currentModelValue = opt.currentValue
      if (opt.id === 'thought_level') this.currentEffort = opt.currentValue
      if (opt.id === 'mode') this.currentMode = fromAcpMode(opt.currentValue)
    }
    this.currentModel = this.currentEffort ? `${this.currentModelValue}-${this.currentEffort}` : this.currentModelValue
  }

  private async startHandshake(options: GoogleSessionOptions): Promise<boolean> {
    const resuming = Boolean(options.resumeSessionId)
    try {
      await this.client.request('initialize', {
        protocolVersion: 1,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false } }
      })
      const meta = options.systemPromptAppend
        ? { _meta: { antigravity: { systemPrompt: { append: options.systemPromptAppend } } } }
        : {}
      const created = options.resumeSessionId
        ? await this.client.request('session/resume', {
            sessionId: options.resumeSessionId,
            cwd: this.cwd,
            mcpServers: [],
            ...meta
          })
        : await this.client.request('session/new', {
            cwd: this.cwd,
            mcpServers: [],
            ...meta
          })
      const parsed = parseAcpInit(created)
      this.sessionId = parsed.sessionId
      this.currentModel = parsed.modelId
      this.currentModelValue = parsed.modelValue
      this.currentEffort = parsed.thoughtLevel
      this.currentMode = parsed.permissionMode

      if (options.model && options.model !== 'default' && options.model !== this.currentModelValue) {
        const res = await this.client.request('session/set_config_option', {
          sessionId: this.sessionId,
          configId: 'model',
          value: options.model
        })
        this.syncConfigOptions(res.configOptions)
      }
      if (options.effort && options.effort !== this.currentEffort) {
        const res = await this.client.request('session/set_config_option', {
          sessionId: this.sessionId,
          configId: 'thought_level',
          value: options.effort
        })
        this.syncConfigOptions(res.configOptions)
      }
      if (options.permissionMode) {
        const acpMode = toAcpMode(options.permissionMode)
        if (acpMode && fromAcpMode(acpMode) !== this.currentMode) {
          await this.client.request('session/set_mode', {
            sessionId: this.sessionId,
            modeId: acpMode
          })
          this.currentMode = fromAcpMode(acpMode)
        }
      }

      this.init = { ...parsed.init, permissionMode: this.currentMode }
      options.onInit(this.paneId, this.init)
      this.onEvent(this.paneId, {
        type: 'system',
        subtype: 'init',
        session_id: parsed.sessionId,
        cwd: this.cwd,
        model: this.currentModel,
        permissionMode: this.currentMode,
        slash_commands: [],
        mcp_servers: []
      })
      return true
    } catch (err) {
      if (!this.client.isAlive()) return false
      const formatted = formatAgyError(err)
      const isResumeFailure = resuming && !/not signed in/i.test(formatted)
      this.onEvent(this.paneId, {
        type: 'result',
        subtype: isResumeFailure ? 'resume_failed' : 'error_during_execution',
        is_error: true,
        result: isResumeFailure ? formatAgyResumeError(err) : formatted,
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

  /** agy never says which prompt it is on; the chat moves a queued prompt out of the queue only on this frame. */
  private emitLifecycle(promptUuid: string, state: 'started' | 'completed' | 'discarded'): void {
    this.onEvent(this.paneId, {
      type: 'command_lifecycle',
      command_uuid: promptUuid,
      state,
      uuid: randomUUID(),
      ...(this.sessionId ? { session_id: this.sessionId } : {})
    })
  }

  send(content: UserContentBlock[], uuid: string): void {
    if (!this.client.isAlive() || !Array.isArray(content) || content.length === 0) return
    this.promptQueue = this.promptQueue.then(async () => {
      const ready = await this.handshake
      if (!ready || !this.client.isAlive() || !this.sessionId) return
      const prompt = toAcpPromptBlocks(content)
      if (prompt.length === 0) {
        this.emitLifecycle(uuid, 'discarded')
        return
      }

      const startedAt = Date.now()
      const translator = new AcpTurnTranslator(this.sessionId, this.currentModel, (ev) =>
        this.onEvent(this.paneId, ev)
      )
      this.translator = translator
      this.seenToolCalls.clear()
      this.settledToolCalls.clear()
      this.turnActive = true
      this.emitLifecycle(uuid, 'started')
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
        if (this.client.isAlive()) this.emitLifecycle(uuid, 'completed')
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
    if (subtype === 'get_settings') {
      const ready = await this.handshake
      if (!ready || !this.sessionId) throw new Error('Google session is not ready')
      return {
        applied: {
          model: this.currentModelValue,
          ...(this.currentEffort ? { effort: this.currentEffort } : {})
        }
      }
    }
    if (subtype === 'apply_flag_settings') {
      const ready = await this.handshake
      if (!ready || !this.sessionId) throw new Error('Google session is not ready')
      const settings = isRecord(fields.settings) ? fields.settings : {}
      if (typeof settings.model === 'string' && settings.model !== '' && settings.model !== 'default') {
        const res = await this.client.request('session/set_config_option', {
          sessionId: this.sessionId,
          configId: 'model',
          value: settings.model
        })
        this.syncConfigOptions(res.configOptions)
      }
      if (typeof settings.effortLevel === 'string' && settings.effortLevel !== '') {
        const res = await this.client.request('session/set_config_option', {
          sessionId: this.sessionId,
          configId: 'thought_level',
          value: settings.effortLevel
        })
        this.syncConfigOptions(res.configOptions)
      }
      return {
        applied: {
          model: this.currentModelValue,
          ...(this.currentEffort ? { effort: this.currentEffort } : {})
        }
      }
    }
    if (subtype === 'set_permission_mode') {
      const ready = await this.handshake
      if (!ready || !this.sessionId) throw new Error('Google session is not ready')
      const requested = typeof fields.mode === 'string' ? fields.mode : ''
      const acpMode = toAcpMode(requested)
      if (!acpMode) {
        throw new Error(
          requested === 'bypassPermissions'
            ? 'Bypass permissions is not supported in Google sessions'
            : `Permission mode not supported in Google sessions: ${requested}`
        )
      }
      await this.client.request('session/set_mode', {
        sessionId: this.sessionId,
        modeId: acpMode
      })
      this.currentMode = fromAcpMode(acpMode)
      this.onEvent(this.paneId, {
        type: 'system',
        subtype: 'status',
        status: null,
        permissionMode: this.currentMode,
        session_id: this.sessionId
      })
      return { mode: this.currentMode }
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
