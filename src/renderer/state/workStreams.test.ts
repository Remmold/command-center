import { describe, expect, it } from 'vitest'
import { DAY_MS, type WorkStream } from '../../shared/workBoard'
import type { Workspace } from '../../shared/types'
import type { HostedRow } from './sessionList'
import { streamRows, waitsOnYou, whereParts } from './workStreams'

const NOW = 1_800_000_000_000

const stream = (name: string, over: Partial<WorkStream> = {}): WorkStream => ({
  key: name,
  name,
  asks: [],
  updatedAt: NOW,
  updatedBy: { paneId: 'p', sessionId: null, cwd: 'C:/src/cc', repoName: 'cc' },
  ...over
})

const WORKSPACE = { id: 'cc', repoGroupKey: 'k', repoName: 'cc', worktreeTag: '' } as Workspace
const hosted = (paneId: string): HostedRow => ({
  kind: 'hosted',
  key: `hosted:${paneId}`,
  paneId,
  workspace: WORKSPACE,
  repoName: 'cc',
  title: 'chat',
  lastActivityAt: 0,
  placeId: `pane:${paneId}`,
  status: 'running',
  statusSince: 0
})

describe('waitsOnYou', () => {
  it('is the waiting-for-you state, or waiting on me or you', () => {
    expect(waitsOnYou({ state: 'waiting for you' })).toBe(true)
    expect(waitsOnYou({ state: 'fixing', waiting: 'me' })).toBe(true)
    expect(waitsOnYou({ state: 'fixing', waiting: 'You' })).toBe(true)
    expect(waitsOnYou({ state: 'fixing', waiting: 'me to test port 4175' })).toBe(true)
    expect(waitsOnYou({ state: 'fixing', waiting: 'Jozelle' })).toBe(false)
    expect(waitsOnYou({ state: 'fixing', waiting: 'merge queue' })).toBe(false)
    expect(waitsOnYou({})).toBe(false)
  })
})

describe('streamRows', () => {
  it('sorts waiting on you, then active, then blocked, then done; newest update first within each', () => {
    const rows = streamRows(
      [
        stream('done', { state: 'done', doneAt: NOW }),
        stream('blocked', { state: 'blocked' }),
        stream('older active', { state: 'building', updatedAt: NOW - 10 }),
        stream('newer active', { state: 'fixing' }),
        stream('mine', { state: 'reviewing', waiting: 'me' }),
        stream('no state')
      ],
      [],
      NOW
    )
    expect(rows.map((r) => r.stream.name)).toEqual(['mine', 'newer active', 'no state', 'older active', 'blocked', 'done'])
    expect(rows[0].waitingOnYou).toBe(true)
  })

  it('marks a stream a day without an update stale, never a done one, and finds its hosted writer', () => {
    const rows = streamRows(
      [stream('old', { updatedAt: NOW - DAY_MS, updatedBy: { paneId: 'gone', sessionId: null, cwd: '', repoName: 'cc' } }), stream('old done', { state: 'done', updatedAt: NOW - DAY_MS, doneAt: NOW - 1 })],
      [hosted('p')],
      NOW
    )
    expect(rows.map((r) => [r.stream.name, r.stale, r.row?.paneId ?? null])).toEqual([
      ['old', true, null],
      ['old done', false, 'p']
    ])
  })
})

describe('whereParts', () => {
  it('splits out localhost and 127.0.0.1 URLs, without trailing punctuation', () => {
    expect(whereParts('PR #1331 · continuum-incidentdate · http://localhost:4175')).toEqual([
      { kind: 'text', text: 'PR #1331 · continuum-incidentdate · ' },
      { kind: 'url', url: 'http://localhost:4175' }
    ])
    expect(whereParts('(http://127.0.0.1:5173/board), then')).toEqual([
      { kind: 'text', text: '(' },
      { kind: 'url', url: 'http://127.0.0.1:5173/board' },
      { kind: 'text', text: '), then' }
    ])
  })

  it('leaves other hosts and plain text as text', () => {
    expect(whereParts('https://github.com/x/y/pull/1 on port 4175')).toEqual([{ kind: 'text', text: 'https://github.com/x/y/pull/1 on port 4175' }])
    expect(whereParts('http://localhost.evil.com:80')).toEqual([{ kind: 'text', text: 'http://localhost.evil.com:80' }])
  })
})
