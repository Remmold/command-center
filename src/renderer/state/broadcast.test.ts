import { describe, expect, it } from 'vitest'
import type { SessionStatus } from '../../shared/types'
import { broadcastResult, broadcastTargets } from './broadcast'
import type { HostedRow, ObservedRow, SessionGroup } from './sessionList'

const hosted = (paneId: string, status: SessionStatus): HostedRow =>
  ({ kind: 'hosted', key: paneId, paneId, title: paneId, status, statusSince: 0 }) as unknown as HostedRow
const observed = { kind: 'observed', key: 'o', sessionId: 'o', title: 'vscode', status: 'live' } as unknown as ObservedRow

describe('broadcastTargets', () => {
  it('offers every hosted session that has had a turn, in list order, ticking Running and Your turn', () => {
    const groups: SessionGroup[] = [
      { id: 'needs-you', rows: [hosted('appr', 'needs-approval'), hosted('turn', 'your-turn')] },
      { id: 'running', rows: [hosted('run', 'running')] },
      { id: 'idle', rows: [hosted('idle', 'idle')] },
      { id: 'in-vscode', rows: [observed] }
    ]
    expect(broadcastTargets(groups).map((t) => [t.row.paneId, t.ticked])).toEqual([
      ['appr', false],
      ['turn', true],
      ['run', true]
    ])
  })
})

describe('broadcastResult', () => {
  it('counts the sessions reached and names the ones missed', () => {
    expect(broadcastResult([{ title: 'a', reached: true }])).toBe('Sent to 1 session')
    expect(broadcastResult([{ title: 'a', reached: true }, { title: 'b', reached: false }, { title: 'c', reached: false }])).toBe(
      'Sent to 1 session; did not reach b, c'
    )
  })
})
