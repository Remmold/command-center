import { describe, expect, it } from 'vitest'
import type { Workspace } from '../../shared/types'
import type { RecentCommit, StreamChange } from '../../shared/workBoard'
import { TODAY_MAX, todayFeed } from './todayFeed'

const NOW = new Date(2026, 11, 8, 15, 0).getTime()
const MIN = 60_000

const ws = (id: string, repoName: string, worktreeTag = ''): Workspace => ({ id, repoName, worktreeTag }) as Workspace
const WORKSPACES = [ws('main', 'command-center'), ws('wt', 'command-center', 'wider-reads')]

const change = (at: number, field: StreamChange['field'], from?: string, to?: string): StreamChange => ({
  at,
  key: '#1331 card',
  stream: '#1331 card',
  field,
  ...(from !== undefined && { from }),
  ...(to !== undefined && { to })
})
const commit = (sha: string, at: number, workspaceId = 'main'): RecentCommit => ({ workspaceId, sha, at, subject: `commit ${sha}` })

describe('todayFeed', () => {
  it('merges stream changes and commits, newest first, with each change in words', () => {
    const feed = todayFeed({
      changes: [change(NOW - 50 * MIN, 'created', undefined, 'building'), change(NOW - 30 * MIN, 'state', 'building', 'fixing'), change(NOW - 10 * MIN, 'now', 'old', 'Round 2 fixes')],
      commits: [commit('aaa', NOW - 20 * MIN, 'wt'), commit('bbb', NOW - 40 * MIN)],
      workspaces: WORKSPACES,
      now: NOW
    })
    expect(feed.map((e) => [e.kind, e.tag, e.text])).toEqual([
      ['change', '#1331 card', 'Round 2 fixes'],
      ['commit', 'wider-reads', 'commit aaa'],
      ['change', '#1331 card', 'building → fixing'],
      ['commit', 'command-center', 'commit bbb'],
      ['change', '#1331 card', 'started · building']
    ])
  })

  it("leaves out yesterday's changes and shows a commit two worktrees share once", () => {
    const yesterday = new Date(2026, 11, 7, 23, 0).getTime()
    const feed = todayFeed({
      changes: [change(yesterday, 'now', undefined, 'late night')],
      commits: [commit('same', NOW - MIN, 'main'), commit('same', NOW - MIN, 'wt'), commit('late', yesterday)],
      workspaces: WORKSPACES,
      now: NOW
    })
    expect(feed.map((e) => e.key)).toEqual(['commit:same', 'commit:late'])
  })

  it(`keeps the newest ${TODAY_MAX}`, () => {
    const commits = Array.from({ length: TODAY_MAX + 5 }, (_, i) => commit(`c${i}`, NOW - i * MIN))
    const feed = todayFeed({ changes: [], commits, workspaces: WORKSPACES, now: NOW })
    expect(feed).toHaveLength(TODAY_MAX)
    expect(feed[0].key).toBe('commit:c0')
  })
})
