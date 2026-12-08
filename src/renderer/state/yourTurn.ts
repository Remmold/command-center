import type { ChatItem } from '../../shared/chatItems'
import { plainText } from './plainText'

const HEADING = /^\s{0,3}(?:#{1,6}\s*|\*\*)TL;?DR\b.*\byour turn\b.*$/i
const STEP = /^\s{0,3}\d+[.)]\s+(.*)$/
const NEXT_HEADING = /^\s{0,3}#{1,6}\s/
const FENCE = /^\s*(```|~~~)/

/** Whether each line sits inside a fenced code block, its fence lines included. */
function fencedLines(lines: readonly string[]): boolean[] {
  let open = false
  return lines.map((line) => {
    if (FENCE.test(line)) {
      open = !open
      return true
    }
    return open
  })
}

/**
 * The numbered steps under a reply's "TL;DR — your turn" heading, the box Andreas's instructions end
 * every actionable reply with; empty when the reply has none. The last such box outside a code block
 * wins, and a step's fenced command joins its step.
 */
export function yourTurnSteps(markdown: string): string[] {
  const lines = markdown.split(/\r?\n/)
  const fenced = fencedLines(lines)
  let start = -1
  for (let i = lines.length - 1; i >= 0; i--) {
    if (!fenced[i] && HEADING.test(lines[i])) {
      start = i + 1
      break
    }
  }
  if (start < 0) return []
  const steps: string[] = []
  for (let i = start; i < lines.length; i++) {
    const line = lines[i]
    if (fenced[i]) {
      if (steps.length > 0 && !FENCE.test(line) && line.trim()) steps[steps.length - 1] += ` ${line.trim()}`
      continue
    }
    if (NEXT_HEADING.test(line)) break
    const step = STEP.exec(line)
    if (step) steps.push(step[1])
    else if (steps.length > 0 && /^\s+\S/.test(line)) steps[steps.length - 1] += ` ${line.trim()}`
    else if (steps.length > 0 && line.trim()) break
  }
  return steps.map(plainText).filter(Boolean)
}

/** The steps on one line, numbered, for a row or card: "Your turn: 1. Restart · 2. Open the Board". */
export function stepsLine(steps: readonly string[]): string {
  return `Your turn: ${steps.map((s, i) => `${i + 1}. ${s}`).join(' · ')}`
}

/** The text of the newest assistant message that has any, as markdown; null before one. */
export function lastAssistantMarkdown(items: readonly ChatItem[] = []): string | null {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (item.kind !== 'assistant') continue
    const markdown = item.content
      .filter((b): b is { type: 'text'; text: string } => b.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('\n')
    if (plainText(markdown)) return markdown
  }
  return null
}
