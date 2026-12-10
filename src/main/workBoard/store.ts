import { promises as fs } from 'node:fs'
import { basename, dirname } from 'node:path'
import { applyWorkStatus, boardView, dismissAsk, EMPTY_BOARD, parseBoard, pruneBoard, type WorkBoard, type WorkBoardView } from '../../shared/workBoard'
import { parseWorkStatus, type WorkStatusBlock } from '../../shared/workStatus'

const DEBOUNCE_MS = 500

export interface WorkBoardStoreOptions {
  file: string
  now?: () => number
  debounceMs?: number
  /** The repo a session's folder belongs to; the folder's name until it resolves, or when it fails. */
  repoNameOf?: (cwd: string) => Promise<string | undefined>
}

export interface WorkBoardStore {
  /** Reads the saved board; a missing or unreadable file starts empty. Never rejects. */
  load: () => Promise<void>
  spawned: (paneId: string, cwd: string) => void
  /** Applies every work-status block of a finished top-level assistant message. */
  event: (paneId: string, event: unknown) => void
  list: () => WorkBoardView
  /** Removes one ask, e.g. one whose session closed and can no longer clear it. */
  dismiss: (key: string, text: string) => void
  onChange: (cb: (view: WorkBoardView) => void) => () => void
  /** Writes a pending change now. Never rejects. */
  flush: () => Promise<void>
}

interface Pane {
  cwd: string
  repoName: string
  sessionId: string | null
}

/** The work-status blocks of a stream-json event and its session id; none for anything but a main-thread assistant message. */
export function workStatusOf(event: unknown): { sessionId: string | null; blocks: WorkStatusBlock[] } {
  const e = event as { type?: unknown; parent_tool_use_id?: unknown; session_id?: unknown; message?: { content?: unknown } } | null
  const sessionId = typeof e?.session_id === 'string' && e.session_id !== '' ? e.session_id : null
  if (e?.type !== 'assistant' || e.parent_tool_use_id || !Array.isArray(e.message?.content)) return { sessionId, blocks: [] }
  const blocks = (e.message.content as { type?: unknown; text?: unknown }[]).flatMap((c) =>
    c?.type === 'text' && typeof c.text === 'string' ? parseWorkStatus(c.text) : []
  )
  return { sessionId, blocks }
}

const missing = (err: unknown): boolean => (err as NodeJS.ErrnoException).code === 'ENOENT'

export function createWorkBoardStore({ file, now = Date.now, debounceMs = DEBOUNCE_MS, repoNameOf }: WorkBoardStoreOptions): WorkBoardStore {
  let board: WorkBoard = EMPTY_BOARD
  let saved: WorkBoard = EMPTY_BOARD
  let timer: ReturnType<typeof setTimeout> | null = null
  let writing: Promise<void> = Promise.resolve()
  let listeners: ((view: WorkBoardView) => void)[] = []
  const panes = new Map<string, Pane>()

  const write = (): Promise<void> => {
    if (timer) clearTimeout(timer)
    timer = null
    writing = writing.then(async () => {
      if (board === saved) return
      const next = board
      try {
        await fs.mkdir(dirname(file), { recursive: true })
        await fs.writeFile(`${file}.tmp`, JSON.stringify(next), 'utf-8')
        await fs.rename(`${file}.tmp`, file)
        saved = next
      } catch (err) {
        console.error('could not save the work board', err)
      }
    })
    return writing
  }

  const set = (next: WorkBoard): void => {
    if (next === board) return
    board = next
    if (!timer) timer = setTimeout(() => void write(), debounceMs)
    const view = boardView(board, now())
    for (const cb of listeners) cb(view)
  }

  return {
    load: async () => {
      let loaded: WorkBoard = EMPTY_BOARD
      try {
        loaded = parseBoard(await fs.readFile(file, 'utf-8'))
      } catch (err) {
        if (!missing(err)) console.error('could not read the work board; starting empty', err)
      }
      // Blocks applied while the file was being read are newer than it.
      const merged = { streams: { ...loaded.streams, ...board.streams }, changes: [...loaded.changes, ...board.changes] }
      saved = board === EMPTY_BOARD ? merged : saved
      board = merged
      set(pruneBoard(board, now()))
    },
    spawned: (paneId, cwd) => {
      const pane: Pane = { cwd, repoName: basename(cwd) || cwd, sessionId: panes.get(paneId)?.sessionId ?? null }
      panes.set(paneId, pane)
      void repoNameOf?.(cwd)
        .then((name) => {
          if (name && panes.get(paneId) === pane) pane.repoName = name
        })
        .catch(() => undefined)
    },
    event: (paneId, event) => {
      const { sessionId, blocks } = workStatusOf(event)
      const pane = panes.get(paneId)
      if (pane && sessionId) pane.sessionId = sessionId
      if (blocks.length === 0) return
      const at = now()
      const writer = { paneId, sessionId: pane?.sessionId ?? sessionId, cwd: pane?.cwd ?? '', repoName: pane?.repoName ?? '' }
      set(pruneBoard(blocks.reduce((b, block) => applyWorkStatus(b, block, writer, at), board), at))
    },
    list: () => {
      set(pruneBoard(board, now()))
      return boardView(board, now())
    },
    dismiss: (key, text) => set(dismissAsk(board, key, text)),
    onChange: (cb) => {
      listeners.push(cb)
      return () => {
        listeners = listeners.filter((c) => c !== cb)
      }
    },
    flush: () => write()
  }
}
