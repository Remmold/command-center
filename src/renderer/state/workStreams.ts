import { isLocalUrl } from '../../shared/localPorts'
import { isStale, type WorkStream } from '../../shared/workBoard'
import type { HostedRow } from './sessionList'

export interface StreamRow {
  stream: WorkStream
  /** Not updated for a day and not done. */
  stale: boolean
  waitingOnYou: boolean
  /** The session that last wrote the stream while it is hosted; null once it closed. */
  row: HostedRow | null
}

export type WherePart = { kind: 'text'; text: string } | { kind: 'url'; url: string }

/** The state says so, or `waiting` names the user: "me", "you", or "me " followed by more. */
export function waitsOnYou(stream: Pick<WorkStream, 'state' | 'waiting'>): boolean {
  if (stream.state?.toLowerCase() === 'waiting for you') return true
  const waiting = stream.waiting?.trim().toLowerCase() ?? ''
  return waiting === 'me' || waiting === 'you' || waiting.startsWith('me ')
}

/** Waiting on the user, then active, then blocked, then done. */
function urgency(stream: WorkStream): number {
  if (waitsOnYou(stream)) return 0
  const state = stream.state?.toLowerCase()
  if (state === 'done') return 3
  return state === 'blocked' ? 2 : 1
}

/** Every stream as a table row, most urgent first and the most recently updated first within that. */
export function streamRows(streams: readonly WorkStream[], rows: readonly HostedRow[], now: number): StreamRow[] {
  const byPane = new Map(rows.map((r) => [r.paneId, r]))
  return [...streams]
    .sort((a, b) => urgency(a) - urgency(b) || b.updatedAt - a.updatedAt || a.key.localeCompare(b.key))
    .map((stream) => ({ stream, stale: isStale(stream, now), waitingOnYou: waitsOnYou(stream), row: byPane.get(stream.updatedBy.paneId) ?? null }))
}

const LOCAL_URL = /\bhttps?:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?(?![\w:-]|\.\w)(?:\/\S*)?/gi
const TRAILING = /[.,;:!?)\]'"]+$/

/** A stream's `where` split so its localhost URLs can be opened; anything else, other hosts included, stays text. */
export function whereParts(where: string): WherePart[] {
  const parts: WherePart[] = []
  let from = 0
  for (const match of where.matchAll(LOCAL_URL)) {
    const url = match[0].replace(TRAILING, '')
    const at = match.index ?? 0
    if (!isLocalUrl(url)) continue
    if (at > from) parts.push({ kind: 'text', text: where.slice(from, at) })
    parts.push({ kind: 'url', url })
    from = at + url.length
  }
  if (from < where.length) parts.push({ kind: 'text', text: where.slice(from) })
  return parts
}
