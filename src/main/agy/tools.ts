import { createTwoFilesPatch } from 'diff'
import { isRecord } from '../claude/controlChannel'

export interface MappedTool {
  name: string
  input: Record<string, unknown>
  description?: string
}

/** Strips the leading `/` agy sometimes emits before a Windows drive letter (e.g. `/C:/work/a.txt`). */
function normalizePath(raw: unknown): string {
  if (typeof raw !== 'string') return ''
  return /^\/[A-Za-z]:\//.test(raw) ? raw.slice(1) : raw
}

function firstLocationPath(update: Record<string, unknown>): string {
  const locs = update.locations
  if (!Array.isArray(locs) || locs.length === 0) return ''
  const first = locs[0]
  return isRecord(first) ? normalizePath(first.path) : ''
}

function text(v: unknown): string | undefined {
  return typeof v === 'string' && v !== '' ? v : undefined
}

/** Maps ACP tool names and arguments to Claude's where the fields fit; unknown tools keep their own name. */
export function mapAcpTool(update: Record<string, unknown>): MappedTool {
  const rawName = typeof update.name === 'string' ? update.name : 'unknown'
  const args = isRecord(update.args) ? update.args : isRecord(update.rawInput) ? update.rawInput : {}
  const title = text(update.title)

  if (rawName === 'run_command') {
    const command = text(args.CommandLine) ?? title ?? ''
    const description = text(args.toolSummary) ?? title
    return {
      name: 'Bash',
      input: { command, ...(description ? { description } : {}) },
      ...(description ? { description } : {})
    }
  }

  if (rawName === 'write_file') {
    const filePath = normalizePath(args.Path) || firstLocationPath(update)
    const content = typeof args.Content === 'string' ? args.Content : ''
    return {
      name: 'Write',
      input: { file_path: filePath, content },
      ...(filePath ? { description: filePath } : {})
    }
  }

  if (rawName === 'edit_file') {
    const filePath = normalizePath(args.Path) || firstLocationPath(update)
    const edits = Array.isArray(args.Edits) ? args.Edits.filter(isRecord) : []
    const oldString = typeof args.Target === 'string' ? args.Target : typeof edits[0]?.Target === 'string' ? edits[0].Target : ''
    const newString =
      typeof args.Replacement === 'string'
        ? args.Replacement
        : typeof edits[0]?.Replacement === 'string'
          ? edits[0].Replacement
          : ''
    return {
      name: 'Edit',
      input: { file_path: filePath, old_string: oldString, new_string: newString },
      ...(filePath ? { description: filePath } : {})
    }
  }

  if (rawName === 'read_file') {
    const filePath = normalizePath(args.Path) || firstLocationPath(update)
    const startLine = typeof args.StartLine === 'number' ? args.StartLine : undefined
    const endLine = typeof args.EndLine === 'number' ? args.EndLine : undefined
    const limit = startLine !== undefined && endLine !== undefined && endLine >= startLine ? endLine - startLine + 1 : undefined
    return {
      name: 'Read',
      input: {
        file_path: filePath,
        ...(startLine !== undefined ? { offset: startLine } : {}),
        ...(limit !== undefined ? { limit } : {})
      },
      ...(filePath ? { description: filePath } : {})
    }
  }

  return {
    name: rawName,
    input: { ...args },
    ...(title ? { description: title } : {})
  }
}

/** Extracts displayable output or unified diff from an ACP `tool_call_update`. */
export function extractToolResult(update: Record<string, unknown>): { content: string; isError: boolean } {
  const isError = update.status === 'failed'
  const parts: string[] = []

  if (Array.isArray(update.content)) {
    for (const item of update.content) {
      if (!isRecord(item)) continue
      if (item.type === 'content' && isRecord(item.content) && item.content.type === 'text' && typeof item.content.text === 'string') {
        if (item.content.text) parts.push(item.content.text)
      } else if (item.type === 'diff') {
        const path = normalizePath(item.path) || 'file'
        const newText = typeof item.newText === 'string' ? item.newText : ''
        if (typeof item.oldText === 'string') {
          parts.push(createTwoFilesPatch(`a/${path}`, `b/${path}`, item.oldText, newText, '', '', { context: 3 }))
        } else {
          parts.push(`File written: ${path}`)
        }
      }
    }
  }

  if (parts.length === 0) {
    const rawOut = update.rawOutput
    if (typeof rawOut === 'string') parts.push(rawOut)
    else if (isRecord(rawOut) && typeof rawOut.output === 'string') parts.push(rawOut.output)
  }

  return { content: parts.join('\n'), isError }
}
