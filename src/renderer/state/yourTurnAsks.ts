import { PLAN_TOOL, QUESTION_TOOL } from '../../shared/approval'
import type { ChatItem } from '../../shared/chatItems'
import { findTestFlows } from '../../shared/testFlow'
import type { WorkStream } from '../../shared/workBoard'
import { mentionsWorkStatus, parseWorkStatus, type AskKind } from '../../shared/workStatus'
import { guessAskKind } from './askKind'
import type { ApprovalLine } from './dashboardApprovals'
import { plainText } from './plainText'
import type { HostedRow } from './sessionList'
import { lastAssistantMarkdown, yourTurnSteps } from './yourTurn'

export type TurnKind = AskKind | 'answer'

export const TURN_KINDS: readonly TurnKind[] = ['approve', 'answer', 'test', 'tell', 'decide', 'run', 'review', 'reply']

export const TURN_LABEL: Record<TurnKind, string> = {
  approve: 'Approve',
  answer: 'Answer',
  test: 'Test',
  tell: 'Tell',
  decide: 'Decide',
  run: 'Run',
  review: 'Review',
  reply: 'Reply'
}

export interface TurnAsk {
  key: string
  kind: TurnKind
  text: string
  /** board: a work-status block's ask; app: an approval, question or plan the chat waits on; guessed: from the last reply, sorted by keywords. */
  source: 'board' | 'app' | 'guessed'
  paneId: string
  /** The session while it is hosted; null once it closed. */
  row: HostedRow | null
  repoName: string
  stream?: string
  /** The board stream a board ask belongs to; what Dismiss removes it from. */
  streamKey?: string
  /** Epoch ms it first appeared. */
  since: number
  /** The session's chat was on screen after the ask appeared. */
  seen: boolean
  /** What Done sends to the session; null where Done does not apply. */
  done: string | null
  /** The approval request an app ask stands for. */
  requestId?: string
  /** A Test ask whose session wrote a test flow, which Open test flow shows. */
  testFlow: boolean
}

export interface TurnGroup {
  kind: TurnKind
  label: string
  asks: TurnAsk[]
}

export interface YourTurnInput {
  streams: readonly WorkStream[]
  approvals: readonly ApprovalLine[]
  /** Every hosted session. */
  rows: readonly HostedRow[]
  chatItems: Readonly<Record<string, readonly ChatItem[]>>
  /** When each session's chat was last on screen, by pane id. */
  openedAt: Readonly<Record<string, number>>
  testFlowsFolder: string
}

const LINE_MAX = 160
const NO_ITEMS: readonly ChatItem[] = []

/** True when a reply since the last user message holds a work-status block: the session published its asks itself. */
export function publishedSinceUser(items: readonly ChatItem[]): boolean {
  for (let i = items.length - 1; i >= 0; i--) {
    const item = items[i]
    if (item.kind === 'user') return false
    if (item.kind !== 'assistant') continue
    const published = item.content.some(
      (b) => b.type === 'text' && typeof b.text === 'string' && mentionsWorkStatus(b.text) && parseWorkStatus(b.text).length > 0
    )
    if (published) return true
  }
  return false
}

/** The reply's last line as plain text, cut short: usually the question it ends on. */
function lastLine(markdown: string | null): string {
  const line = markdown
    ?.split(/\r?\n/)
    .map(plainText)
    .filter(Boolean)
    .at(-1)
  if (!line) return 'Waiting for your reply'
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX)}…` : line
}

const doneText = (text: string): string => `Done: ${text}`

function appAsk(line: ApprovalLine): { kind: TurnKind; text: string } {
  if (line.request.toolName === QUESTION_TOOL) return { kind: 'answer', text: line.target || 'Answer a question' }
  if (line.request.toolName === PLAN_TOOL) return { kind: 'approve', text: 'Approve the plan' }
  return { kind: 'approve', text: line.target ? `${line.kind}: ${line.target}` : `Allow ${line.kind}` }
}

/**
 * Everything waiting on the user, grouped by kind in `TURN_KINDS` order with empty groups left out: board asks, the
 * approvals, questions and plans the chats wait on, and for a Your turn session that published no block since the
 * user last wrote, its TL;DR steps sorted by keywords (or one Reply ask without steps). Unseen asks come first in a
 * group, then the longest waiting.
 */
export function yourTurnGroups(input: YourTurnInput): TurnGroup[] {
  const rows = new Map(input.rows.map((r) => [r.paneId, r]))
  const seen = (paneId: string, since: number): boolean => {
    const opened = input.openedAt[paneId]
    return opened !== undefined && since <= opened
  }
  const wroteTestFlow = (row: HostedRow | null): boolean =>
    row !== null &&
    findTestFlows({ items: input.chatItems[row.paneId] ?? NO_ITEMS, folder: input.testFlowsFolder, repoName: '' }).some((p) => p.source === 'session')
  const asks: TurnAsk[] = []

  for (const stream of input.streams) {
    const paneId = stream.updatedBy.paneId
    const row = rows.get(paneId) ?? null
    for (const ask of stream.asks) {
      asks.push({
        key: `board:${stream.key}:${ask.kind}:${ask.text}`,
        kind: ask.kind,
        text: ask.text,
        source: 'board',
        paneId,
        row,
        repoName: row?.repoName ?? stream.updatedBy.repoName,
        stream: stream.name,
        streamKey: stream.key,
        since: ask.firstSeenAt,
        seen: seen(paneId, ask.firstSeenAt),
        done: row ? doneText(ask.text) : null,
        testFlow: ask.kind === 'test' && wroteTestFlow(row)
      })
    }
  }

  for (const line of input.approvals) {
    const { paneId, requestId, raisedAt } = line.request
    const row = rows.get(paneId) ?? null
    asks.push({
      key: `app:${requestId}`,
      ...appAsk(line),
      source: 'app',
      paneId,
      row,
      repoName: row?.repoName ?? '',
      since: raisedAt,
      seen: seen(paneId, raisedAt),
      done: null,
      requestId,
      testFlow: false
    })
  }

  for (const row of input.rows) {
    if (row.status !== 'your-turn') continue
    const items = input.chatItems[row.paneId] ?? NO_ITEMS
    if (publishedSinceUser(items)) continue
    const markdown = lastAssistantMarkdown(items)
    const steps = markdown === null ? [] : yourTurnSteps(markdown)
    const base = { source: 'guessed' as const, paneId: row.paneId, row, repoName: row.repoName, since: row.statusSince, seen: seen(row.paneId, row.statusSince) }
    if (steps.length === 0) {
      asks.push({ ...base, key: `guessed:${row.paneId}`, kind: 'reply', text: lastLine(markdown), done: null, testFlow: false })
      continue
    }
    steps.forEach((step, i) => {
      const kind = guessAskKind(step)
      asks.push({ ...base, key: `guessed:${row.paneId}:${i}`, kind, text: step, done: doneText(step), testFlow: kind === 'test' && wroteTestFlow(row) })
    })
  }

  return TURN_KINDS.flatMap((kind) => {
    const group = asks
      .filter((a) => a.kind === kind)
      .sort((a, b) => Number(a.seen) - Number(b.seen) || a.since - b.since || a.key.localeCompare(b.key))
    return group.length > 0 ? [{ kind, label: TURN_LABEL[kind], asks: group }] : []
  })
}
