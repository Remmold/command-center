import { describe, expect, it } from 'vitest'
import { applyWorkStatus, boardView, DAY_MS, dismissAsk, EMPTY_BOARD, parseBoard, pruneBoard, streamKey, type StreamWriter, type WorkBoard } from './workBoard'
import type { WorkStatusBlock } from './workStatus'

const writer: StreamWriter = { paneId: 'p1', sessionId: 's1', cwd: 'C:\\repo', repoName: 'repo' }
const T0 = new Date(2026, 11, 8, 10, 0).getTime()
const HOUR = 60 * 60 * 1000

const block = (b: Partial<WorkStatusBlock>): WorkStatusBlock => ({ stream: 'Card', asks: [], ...b })
const apply = (board: WorkBoard, b: Partial<WorkStatusBlock>, at = T0, by = writer): WorkBoard => applyWorkStatus(board, block(b), by, at)

describe('work board', () => {
  it('replaces a stream with each block, fields and asks alike', () => {
    let board = apply(EMPTY_BOARD, { state: 'fixing', now: 'a', where: 'PR 1', asks: [{ kind: 'test', text: 'one' }] })
    board = apply(board, { state: 'reviewing', asks: [{ kind: 'tell', text: 'two' }] }, T0 + HOUR, { ...writer, paneId: 'p2' })
    const stream = board.streams.card
    expect(stream).toMatchObject({ name: 'Card', state: 'reviewing', updatedAt: T0 + HOUR, updatedBy: { paneId: 'p2' } })
    expect(stream.where).toBeUndefined()
    expect(stream.now).toBeUndefined()
    expect(stream.asks).toEqual([{ kind: 'tell', text: 'two', firstSeenAt: T0 + HOUR }])
  })

  it('keeps an ask its first-seen time while its text reappears', () => {
    let board = apply(EMPTY_BOARD, { asks: [{ kind: 'test', text: 'retest' }] })
    board = apply(board, { asks: [{ kind: 'test', text: 'retest' }, { kind: 'run', text: 'restart' }] }, T0 + HOUR)
    expect(board.streams.card.asks.map((a) => a.firstSeenAt)).toEqual([T0, T0 + HOUR])
  })

  it('dismisses one ask until a later block repeats it', () => {
    const board = apply(EMPTY_BOARD, { asks: [{ kind: 'test', text: 'retest' }, { kind: 'run', text: 'restart' }] })
    const dismissed = dismissAsk(board, 'card', 'retest')
    expect(dismissed.streams.card.asks.map((a) => a.text)).toEqual(['restart'])
    expect(dismissAsk(dismissed, 'card', 'retest')).toBe(dismissed)
    expect(dismissAsk(board, 'gone', 'retest')).toBe(board)
    expect(apply(dismissed, { asks: [{ kind: 'test', text: 'retest' }] }, T0 + HOUR).streams.card.asks.map((a) => a.text)).toEqual(['retest'])
  })

  it('keys streams by trimmed, lower-cased name', () => {
    expect(streamKey('  #1331 Incident Card ')).toBe('#1331 incident card')
    let board = apply(EMPTY_BOARD, { stream: 'Incident card', state: 'fixing' })
    board = apply(board, { stream: ' incident CARD ', state: 'done' })
    expect(Object.keys(board.streams)).toEqual(['incident card'])
    expect(board.streams['incident card'].name).toBe('incident CARD')
  })

  it('logs creation, state moves and new now lines only', () => {
    let board = apply(EMPTY_BOARD, { state: 'building', now: 'a' })
    board = apply(board, { state: 'building', now: 'a', next: 'x' }, T0 + 1)
    board = apply(board, { state: 'fixing', now: 'b' }, T0 + 2)
    expect(board.changes.map(({ at, field, from, to }) => ({ at, field, from, to }))).toEqual([
      { at: T0, field: 'created', from: undefined, to: 'building' },
      { at: T0, field: 'now', from: undefined, to: 'a' },
      { at: T0 + 2, field: 'state', from: 'building', to: 'fixing' },
      { at: T0 + 2, field: 'now', from: 'a', to: 'b' }
    ])
  })

  it('keeps changes from today and yesterday only', () => {
    const twoDaysAgo = new Date(2026, 11, 6, 23, 59).getTime()
    const yesterday = new Date(2026, 11, 7, 0, 1).getTime()
    let board = apply(EMPTY_BOARD, { stream: 'old', state: 'building' }, twoDaysAgo)
    board = apply(board, { stream: 'new', state: 'building' }, yesterday)
    expect(pruneBoard(board, T0).changes.map((c) => c.stream)).toEqual(['new'])
  })

  it('drops a done stream a day after it became done', () => {
    let board = apply(EMPTY_BOARD, { state: 'done' })
    board = apply(board, { state: 'done', now: 'still done' }, T0 + 20 * HOUR)
    expect(board.streams.card.doneAt).toBe(T0)
    expect(pruneBoard(board, T0 + DAY_MS - 1).streams.card).toBeDefined()
    expect(pruneBoard(board, T0 + DAY_MS).streams.card).toBeUndefined()
    expect(apply(board, { state: 'fixing' }).streams.card.doneAt).toBeUndefined()
  })

  it('marks a stream not updated for a day stale without removing it', () => {
    const board = apply(EMPTY_BOARD, { state: 'fixing' })
    expect(boardView(board, T0 + DAY_MS - 1).streams[0].stale).toBe(false)
    expect(pruneBoard(board, T0 + 3 * DAY_MS).streams.card).toBeDefined()
    expect(boardView(board, T0 + DAY_MS).streams[0].stale).toBe(true)
    expect(boardView(apply(EMPTY_BOARD, { state: 'done' }), T0 + DAY_MS - 1).streams[0].stale).toBe(false)
  })

  it('reads back what it saved, and loads a corrupt file as empty', () => {
    const board = apply(EMPTY_BOARD, { state: 'fixing', asks: [{ kind: 'decide', text: 'pick' }] })
    expect(parseBoard(JSON.stringify(board))).toEqual(board)
    expect(parseBoard('{not json')).toEqual(EMPTY_BOARD)
    expect(parseBoard('[1,2]')).toEqual(EMPTY_BOARD)
    expect(parseBoard(JSON.stringify({ streams: { a: { key: 'a' } }, changes: [1] }))).toEqual(EMPTY_BOARD)
  })
})
