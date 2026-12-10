import type { AskKind, WorkStatusBlock } from './workStatus'

export const DAY_MS = 24 * 60 * 60 * 1000

/** The hosted session that last wrote a stream. */
export interface StreamWriter {
  paneId: string
  /** The Claude session id, or null before the CLI reported one. */
  sessionId: string | null
  cwd: string
  repoName: string
}

export interface BoardAsk {
  kind: AskKind
  text: string
  /** Epoch ms the ask first appeared; kept while later blocks repeat its text. */
  firstSeenAt: number
}

export interface WorkStream {
  /** `streamKey(name)`; what the board is keyed by. */
  key: string
  /** The name as the latest block wrote it. */
  name: string
  where?: string
  state?: string
  now?: string
  next?: string
  waiting?: string
  asks: BoardAsk[]
  updatedAt: number
  updatedBy: StreamWriter
  /** Epoch ms the stream entered `done`; absent while it is not done. */
  doneAt?: number
}

export interface StreamChange {
  at: number
  key: string
  stream: string
  field: 'created' | 'state' | 'now'
  from?: string
  to?: string
}

export interface WorkBoard {
  streams: Record<string, WorkStream>
  /** Oldest first. */
  changes: StreamChange[]
}

/** What `workBoard:list` and `workBoard:changed` carry. */
export interface WorkBoardView {
  streams: (WorkStream & { stale: boolean })[]
  changes: StreamChange[]
}

/** A commit from the last hours in a workspace with a hosted session, for the Dashboard's Today feed. */
export interface RecentCommit {
  workspaceId: string
  sha: string
  /** Commit time, epoch ms. */
  at: number
  subject: string
}

export const EMPTY_BOARD: WorkBoard = { streams: {}, changes: [] }

export const streamKey = (name: string): string => name.trim().toLowerCase()

/** Not updated for a day and not done; still shown, marked stale. */
export const isStale = (stream: WorkStream, now: number): boolean => stream.doneAt === undefined && now - stream.updatedAt >= DAY_MS

/** Local midnight at the start of yesterday; changes before it are dropped. */
function startOfYesterday(now: number): number {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  day.setDate(day.getDate() - 1)
  return day.getTime()
}

/** The board with `block` applied as its stream's full snapshot: fields and asks replaced, an ask's first-seen time kept. */
export function applyWorkStatus(board: WorkBoard, block: WorkStatusBlock, writer: StreamWriter, at: number): WorkBoard {
  const key = streamKey(block.stream)
  if (key === '') return board
  const prev = board.streams[key]
  const asks = block.asks.map((a) => ({ ...a, firstSeenAt: prev?.asks.find((p) => p.text === a.text)?.firstSeenAt ?? at }))
  const done = block.state === 'done'
  const stream: WorkStream = {
    key,
    name: block.stream.trim(),
    ...(block.where !== undefined && { where: block.where }),
    ...(block.state !== undefined && { state: block.state }),
    ...(block.now !== undefined && { now: block.now }),
    ...(block.next !== undefined && { next: block.next }),
    ...(block.waiting !== undefined && { waiting: block.waiting }),
    asks,
    updatedAt: at,
    updatedBy: writer,
    ...(done && { doneAt: prev?.doneAt ?? at })
  }
  const change = (field: StreamChange['field'], from: string | undefined, to: string | undefined): StreamChange => ({
    at,
    key,
    stream: stream.name,
    field,
    ...(from !== undefined && { from }),
    ...(to !== undefined && { to })
  })
  const changes: StreamChange[] = []
  if (!prev) changes.push(change('created', undefined, block.state))
  else if (prev.state !== block.state) changes.push(change('state', prev.state, block.state))
  if (block.now !== undefined && prev?.now !== block.now) changes.push(change('now', prev?.now, block.now))
  return { streams: { ...board.streams, [key]: stream }, changes: [...board.changes, ...changes] }
}

/** The board without the stream's ask of that text; the same object when there is none. A later block that repeats it brings it back. */
export function dismissAsk(board: WorkBoard, key: string, text: string): WorkBoard {
  const stream = board.streams[key]
  if (!stream?.asks.some((a) => a.text === text)) return board
  return { ...board, streams: { ...board.streams, [key]: { ...stream, asks: stream.asks.filter((a) => a.text !== text) } } }
}

/** The board without done streams a day past done and changes from before yesterday; the same object when nothing went. */
export function pruneBoard(board: WorkBoard, now: number): WorkBoard {
  const since = startOfYesterday(now)
  const expired = Object.values(board.streams).filter((s) => s.doneAt !== undefined && now - s.doneAt >= DAY_MS)
  const oldChanges = board.changes.some((c) => c.at < since)
  if (expired.length === 0 && !oldChanges) return board
  const streams = { ...board.streams }
  for (const s of expired) delete streams[s.key]
  return { streams, changes: oldChanges ? board.changes.filter((c) => c.at >= since) : board.changes }
}

export function boardView(board: WorkBoard, now: number): WorkBoardView {
  return { streams: Object.values(board.streams).map((s) => ({ ...s, stale: isStale(s, now) })), changes: board.changes }
}

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

const isStream = (v: unknown): v is WorkStream =>
  isRecord(v) &&
  typeof v.key === 'string' &&
  typeof v.name === 'string' &&
  typeof v.updatedAt === 'number' &&
  Array.isArray(v.asks) &&
  v.asks.every((a) => isRecord(a) && typeof a.kind === 'string' && typeof a.text === 'string' && typeof a.firstSeenAt === 'number') &&
  isRecord(v.updatedBy) &&
  typeof v.updatedBy.paneId === 'string'

const isChange = (v: unknown): v is StreamChange =>
  isRecord(v) && typeof v.at === 'number' && typeof v.key === 'string' && typeof v.stream === 'string' && typeof v.field === 'string'

/** A saved board read back; a file that is not JSON or not a board loads empty, and an unreadable entry is skipped. */
export function parseBoard(text: string): WorkBoard {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return EMPTY_BOARD
  }
  if (!isRecord(raw) || !isRecord(raw.streams)) return EMPTY_BOARD
  const streams: Record<string, WorkStream> = {}
  for (const s of Object.values(raw.streams)) if (isStream(s)) streams[s.key] = s
  const changes = Array.isArray(raw.changes) ? raw.changes.filter(isChange) : []
  return { streams, changes }
}
