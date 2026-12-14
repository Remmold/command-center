import { randomUUID } from 'node:crypto'
import type { CliModel, ContentBlock, SessionInit, UserContentBlock } from '../../shared/types'

interface AcpOption {
  value: string
  name: string
}

interface AcpConfigOption {
  id: string
  currentValue?: string
  options?: AcpOption[]
}

interface AcpModelEntry {
  modelId: string
  name: string
}

const KNOWN_EFFORT_SUFFIXES = new Set(['low', 'medium', 'high', 'xhigh'])

const ACP_MODE_BY_CLAUDE: Readonly<Record<string, string>> = {
  default: 'default',
  acceptEdits: 'accept-edits',
  'accept-edits': 'accept-edits',
  auto: 'auto',
  plan: 'plan'
}

const CLAUDE_MODE_BY_ACP: Readonly<Record<string, string>> = {
  default: 'default',
  'accept-edits': 'acceptEdits',
  auto: 'auto',
  plan: 'plan'
}

/** Maps a Command Center permission mode to ACP's modeId; null when unsupported (e.g. bypassPermissions). */
export function toAcpMode(mode: string): string | null {
  return ACP_MODE_BY_CLAUDE[mode] ?? null
}

export function fromAcpMode(acpMode: string): string {
  return CLAUDE_MODE_BY_ACP[acpMode] ?? 'default'
}

/** Converts an ACP `session/new` (or `session/resume`) result into Command Center's SessionInit. */
export function parseAcpInit(result: Record<string, unknown>): {
  sessionId: string
  modelId: string
  modelValue: string
  thoughtLevel: string | undefined
  permissionMode: string
  init: SessionInit
} {
  const sessionId = typeof result.sessionId === 'string' ? result.sessionId : ''
  const modelsObj = result.models as { availableModels?: AcpModelEntry[]; currentModelId?: string } | undefined
  const availableModels = Array.isArray(modelsObj?.availableModels) ? modelsObj.availableModels : []
  const modelId = typeof modelsObj?.currentModelId === 'string' ? modelsObj.currentModelId : ''
  const modesObj = result.modes as { currentModeId?: string } | undefined
  const acpMode = typeof modesObj?.currentModeId === 'string' ? modesObj.currentModeId : 'default'
  const permissionMode = fromAcpMode(acpMode)
  const configOptions = Array.isArray(result.configOptions) ? (result.configOptions as AcpConfigOption[]) : []
  const modelConfig = configOptions.find((c) => c.id === 'model')
  const thoughtConfig = configOptions.find((c) => c.id === 'thought_level')
  const modelValue = typeof modelConfig?.currentValue === 'string' ? modelConfig.currentValue : modelId
  const thoughtLevel = typeof thoughtConfig?.currentValue === 'string' ? thoughtConfig.currentValue : undefined

  const models: CliModel[] = (modelConfig?.options ?? []).map((opt) => {
    const levels = availableModels
      .filter((m) => m.modelId.startsWith(`${opt.value}-`))
      .map((m) => m.modelId.slice(opt.value.length + 1))
      .filter((lvl) => KNOWN_EFFORT_SUFFIXES.has(lvl))
    const defaultLevel = levels.includes('high') ? 'high' : levels[0]
    return {
      value: opt.value,
      resolvedModel: defaultLevel ? `${opt.value}-${defaultLevel}` : opt.value,
      displayName: opt.name,
      description: '',
      supportsEffort: levels.length > 0,
      supportedEffortLevels: levels,
      supportsAutoMode: true
    }
  })

  return {
    sessionId,
    modelId,
    modelValue,
    thoughtLevel,
    permissionMode,
    init: {
      models,
      account: null,
      commands: [],
      permissionMode,
      remoteControl: { available: false, autoStart: false }
    }
  }
}

/** Turns raw ACP/CLI error strings into plain user-facing wording. */
export function formatAgyError(raw: unknown): string {
  const msg = raw instanceof Error ? raw.message : String(raw ?? 'Google session failed')
  if (/not signed in|unauthenticated|auth.*required|login/i.test(msg)) {
    return 'Google CLI (agy) is not signed in. Sign in with `agy login` (or from Settings → Accounts) and try again.'
  }
  if (/resource_exhausted|quota|rate.?limit|429/i.test(msg)) {
    return `Google quota limit reached (${msg}).`
  }
  return msg
}

/** Explains a failed `session/resume` in plain words and invites starting a fresh session. */
export function formatAgyResumeError(raw: unknown): string {
  const base = formatAgyError(raw)
  if (/not signed in/i.test(base)) return base
  return `Could not resume the previous Google session (${base}). Start a fresh session to continue.`
}

export type AcpPromptBlock =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string }

/** Maps Command Center user content blocks (text, base64 images, plain text files) to ACP prompt blocks. */
export function toAcpPromptBlocks(content: readonly UserContentBlock[]): AcpPromptBlock[] {
  const blocks: AcpPromptBlock[] = []
  for (const block of content) {
    if (block.type === 'text') {
      blocks.push({ type: 'text', text: block.text })
    } else if (block.type === 'image') {
      blocks.push({ type: 'image', data: block.source.data, mimeType: block.source.media_type })
    } else if (block.type === 'document' && block.source.type === 'text') {
      blocks.push({ type: 'text', text: `<file name="${block.title}">\n${block.source.data}\n</file>` })
    }
  }
  return blocks
}

export type EmitEvent = (event: unknown) => void

/** Translates one ACP turn's updates into Claude stream-json events (ADR 0013). */
export class AcpTurnTranslator {
  private readonly sessionId: string
  private readonly model: string
  private readonly emit: EmitEvent
  private msgId: string | null = null
  private blocks: ContentBlock[] = []
  private openKind: 'thinking' | 'text' | null = null
  private openIndex = -1
  private lastText = ''

  constructor(sessionId: string, model: string, emit: EmitEvent) {
    this.sessionId = sessionId
    this.model = model
    this.emit = emit
  }

  private ensureMessage(): void {
    if (this.msgId) return
    this.msgId = `agy_${randomUUID()}`
    this.blocks = []
    this.openKind = null
    this.openIndex = -1
    this.emit({
      type: 'stream_event',
      session_id: this.sessionId,
      event: {
        type: 'message_start',
        message: {
          id: this.msgId,
          type: 'message',
          role: 'assistant',
          model: this.model,
          content: []
        }
      }
    })
  }

  private closeBlock(): void {
    if (this.openKind === null) return
    this.emit({
      type: 'stream_event',
      session_id: this.sessionId,
      event: { type: 'content_block_stop', index: this.openIndex }
    })
    this.openKind = null
    this.openIndex = -1
  }

  pushThought(text: string): void {
    if (!text) return
    this.ensureMessage()
    if (this.openKind !== 'thinking') {
      this.closeBlock()
      this.openKind = 'thinking'
      this.openIndex = this.blocks.length
      this.blocks.push({ type: 'thinking', thinking: '' })
      this.emit({
        type: 'stream_event',
        session_id: this.sessionId,
        event: {
          type: 'content_block_start',
          index: this.openIndex,
          content_block: { type: 'thinking', thinking: '' }
        }
      })
    }
    const block = this.blocks[this.openIndex] as { type: 'thinking'; thinking: string }
    block.thinking += text
    this.emit({
      type: 'stream_event',
      session_id: this.sessionId,
      event: {
        type: 'content_block_delta',
        index: this.openIndex,
        delta: { type: 'thinking_delta', thinking: text }
      }
    })
  }

  pushText(text: string): void {
    if (!text) return
    this.ensureMessage()
    if (this.openKind !== 'text') {
      this.closeBlock()
      this.openKind = 'text'
      this.openIndex = this.blocks.length
      this.blocks.push({ type: 'text', text: '' })
      this.emit({
        type: 'stream_event',
        session_id: this.sessionId,
        event: {
          type: 'content_block_start',
          index: this.openIndex,
          content_block: { type: 'text', text: '' }
        }
      })
    }
    const block = this.blocks[this.openIndex] as { type: 'text'; text: string }
    block.text += text
    this.lastText = block.text
    this.emit({
      type: 'stream_event',
      session_id: this.sessionId,
      event: {
        type: 'content_block_delta',
        index: this.openIndex,
        delta: { type: 'text_delta', text }
      }
    })
  }

  flushMessage(): void {
    if (!this.msgId) return
    this.closeBlock()
    const id = this.msgId
    const content = this.blocks
    this.msgId = null
    this.blocks = []
    this.emit({
      type: 'assistant',
      session_id: this.sessionId,
      uuid: randomUUID(),
      message: {
        id,
        role: 'assistant',
        model: this.model,
        content
      }
    })
    this.emit({
      type: 'stream_event',
      session_id: this.sessionId,
      event: { type: 'message_stop' }
    })
  }

  pushToolCall(toolCallId: string, name: string, input: Record<string, unknown>): void {
    this.flushMessage()
    const id = `agy_${randomUUID()}`
    this.emit({
      type: 'assistant',
      session_id: this.sessionId,
      uuid: randomUUID(),
      message: {
        id,
        role: 'assistant',
        model: this.model,
        content: [{ type: 'tool_use', id: toolCallId, name, input }]
      }
    })
  }

  pushToolResult(toolCallId: string, content: string, isError: boolean): void {
    this.emit({
      type: 'user',
      session_id: this.sessionId,
      message: {
        role: 'user',
        content: [{ type: 'tool_result', tool_use_id: toolCallId, content, is_error: isError }]
      }
    })
  }

  finishTurn(stopReason: string, durationMs: number): void {
    this.flushMessage()
    if (stopReason === 'cancelled') {
      this.emit({
        type: 'user',
        session_id: this.sessionId,
        message: {
          role: 'user',
          content: [{ type: 'text', text: '[Request interrupted by user]' }]
        }
      })
      this.emit({
        type: 'result',
        subtype: 'error_during_execution',
        is_error: true,
        duration_ms: durationMs,
        num_turns: 1,
        session_id: this.sessionId
      })
      return
    }
    this.emit({
      type: 'result',
      subtype: 'success',
      is_error: false,
      result: this.lastText,
      duration_ms: durationMs,
      num_turns: 1,
      session_id: this.sessionId
    })
  }

  failTurn(err: unknown, durationMs: number): void {
    this.flushMessage()
    this.emit({
      type: 'result',
      subtype: 'error_during_execution',
      is_error: true,
      result: formatAgyError(err),
      duration_ms: durationMs,
      num_turns: 1,
      session_id: this.sessionId
    })
  }
}
