import { describe, expect, it } from 'vitest'
import type { ChatItem } from '../../shared/chatItems'
import type { BoardFeature, ObservedSession, SessionStatus, SessionStatusEntry, Workspace } from '../../shared/types'
import { dashboard, type DashboardInput } from './dashboard'
import type { Account } from './accounts'
import type { HostedSessionInput } from './sessionList'

const NOW = 1_800_000_000_000

const workspace = (id: string, repoName: string, worktreeTag = '', profileId = 'default'): Workspace => ({
  id,
  name: worktreeTag ? `${repoName}-${worktreeTag}` : repoName,
  path: `C:/src/${id}`,
  createdAt: 0,
  profileId,
  repoGroupKey: `key-${repoName}`,
  repoName,
  worktreeTag
})

const WORKSPACES = [workspace('cc', 'command-center'), workspace('mm', 'mmorpg', 'shard-2')]

const hosted = (paneId: string, title: string, workspaceId = 'cc'): HostedSessionInput => ({
  paneId,
  workspaceId,
  title,
  lastActivityAt: 0
})

const status = (paneId: string, s: SessionStatus, since: number): SessionStatusEntry => ({
  paneId,
  cwd: 'C:/src',
  status: s,
  since
})

const observed = (sessionId: string, title: string, s: ObservedSession['status'], modifiedAt = 0): ObservedSession => ({
  workspaceId: 'cc',
  sessionId,
  title,
  modifiedAt,
  status: s
})

function input(over: Partial<DashboardInput> = {}): DashboardInput {
  return {
    hosted: [],
    statuses: [],
    observed: [],
    workspaces: WORKSPACES,
    identities: {},
    board: { repoGroups: [] },
    profiles: [],
    usage: {},
    chatItems: {},
    observedTail: null,
    now: NOW,
    ...over
  }
}

describe('dashboard: your turn', () => {
  it('has a Reply ask for each Your turn session without steps, longest wait first, and nothing for other sessions', () => {
    const d = dashboard(
      input({
        hosted: [hosted('new', 'newest wait'), hosted('old', 'oldest wait', 'mm'), hosted('run', 'running'), hosted('idle', 'idle')],
        statuses: [status('new', 'your-turn', 300), status('old', 'your-turn', 100), status('run', 'running', 50)]
      })
    )
    expect(d.yourTurn.map((g) => [g.label, g.asks.map((a) => [a.row?.title, a.since, a.row?.workspace.worktreeTag])])).toEqual([
      [
        'Reply',
        [
          ['oldest wait', 100, 'shard-2'],
          ['newest wait', 300, '']
        ]
      ]
    ])
  })
})

describe('dashboard: live sessions', () => {
  it('has a card for exactly the Running, Needs approval and Your turn sessions plus observed Live ones', () => {
    const d = dashboard(
      input({
        hosted: [hosted('run', 'running'), hosted('appr', 'approval'), hosted('turn', 'turn'), hosted('idle', 'idle'), hosted('fresh', 'no status')],
        statuses: [status('run', 'running', 10), status('appr', 'needs-approval', 20), status('turn', 'your-turn', 30), status('idle', 'idle', 40)],
        observed: [observed('o-live', 'vscode live', 'live'), observed('o-quiet', 'vscode quiet', 'quiet')]
      })
    )
    expect(d.live.map((c) => c.row.title).sort()).toEqual(['approval', 'running', 'turn', 'vscode live'])
  })

  it('dates a hosted card by its last status change and an observed card by its transcript', () => {
    const d = dashboard(
      input({
        hosted: [hosted('run', 'running')],
        statuses: [status('run', 'running', 500)],
        observed: [observed('o', 'vscode', 'live', 900)]
      })
    )
    expect(d.live.map((c) => [c.row.title, c.lastEventAt])).toEqual([
      ['vscode', 900],
      ['running', 500]
    ])
  })
})

const user = (id: string, text: string): ChatItem => ({ kind: 'user', id, text })
const assistant = (id: string, ...blocks: Array<{ type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown }>): ChatItem => ({
  kind: 'assistant',
  id,
  content: blocks,
  raw: { type: 'assistant', message: { role: 'assistant', content: blocks } } as never
})
const text = (t: string) => ({ type: 'text' as const, text: t })

describe('dashboard: live session snippet', () => {
  it('is the text of the last assistant message, as plain text', () => {
    const d = dashboard(
      input({
        hosted: [hosted('run', 'running')],
        statuses: [status('run', 'running', 10)],
        chatItems: {
          run: [
            assistant('a1', text('first answer')),
            user('u1', 'next please'),
            assistant('a2', text('## Done\n\nI fixed **the bug** in `parse()`.\n\n- see [the docs](http://x)')),
            user('u2', 'thanks')
          ]
        }
      })
    )
    expect(d.live[0].snippet).toBe('Done I fixed the bug in parse(). see the docs')
  })

  it('skips assistant messages that only call tools, and is null before any text', () => {
    const tool = { type: 'tool_use' as const, id: 't', name: 'Read', input: {} }
    const d = dashboard(
      input({
        hosted: [hosted('a', 'with text'), hosted('b', 'tools only')],
        statuses: [status('a', 'running', 20), status('b', 'running', 10)],
        chatItems: { a: [assistant('a1', text('reading the file')), assistant('a2', tool)], b: [assistant('b1', tool)] }
      })
    )
    expect(d.live.map((c) => c.snippet)).toEqual(['reading the file', null])
  })

  it('comes from the tail for the observed session being followed, and is null for other observed ones', () => {
    const d = dashboard(
      input({
        observed: [observed('followed', 'followed', 'live', 20), observed('other', 'other', 'live', 10)],
        observedTail: { workspaceId: 'cc', sessionId: 'followed', items: [assistant('x', text('tail text'))] }
      })
    )
    expect(d.live.map((c) => [c.row.title, c.snippet])).toEqual([
      ['followed', 'tail text'],
      ['other', null]
    ])
  })
})

describe('dashboard: your turn steps', () => {
  const reply = 'Fixed it.\n\n### TL;DR — your turn\n\n1. Restart `pnpm dev`\n2. Open the Board'

  it('are the last reply’s TL;DR steps, for Your turn sessions only', () => {
    const d = dashboard(
      input({
        hosted: [hosted('turn', 'turn'), hosted('appr', 'approval'), hosted('run', 'running')],
        statuses: [status('turn', 'your-turn', 30), status('appr', 'needs-approval', 20), status('run', 'running', 10)],
        chatItems: { turn: [assistant('t', text(reply))], appr: [assistant('a', text(reply))], run: [assistant('r', text(reply))] }
      })
    )
    expect(d.yourTurn.map((g) => [g.kind, g.asks.map((a) => a.text)])).toEqual([
      ['run', ['Restart pnpm dev']],
      ['reply', ['Open the Board']]
    ])
    expect(d.live.map((c) => [c.row.title, c.steps])).toEqual([
      ['turn', ['Restart pnpm dev', 'Open the Board']],
      ['approval', []],
      ['running', []]
    ])
  })

  it('are absent when the last reply has no TL;DR box, even if an earlier one did', () => {
    const d = dashboard(
      input({
        hosted: [hosted('turn', 'turn')],
        statuses: [status('turn', 'your-turn', 30)],
        chatItems: { turn: [assistant('old', text(reply)), user('u', 'done'), assistant('new', text('All good, nothing to do.'))] }
      })
    )
    expect(d.yourTurn.flatMap((g) => g.asks.map((a) => [a.kind, a.text, a.done]))).toEqual([['reply', 'All good, nothing to do.', null]])
    expect(d.live[0].steps).toEqual([])
  })
})

describe('dashboard: usage per account', () => {
  it('has one row per profile with the same windows the strip shows', () => {
    const d = dashboard(
      input({
        profiles: [
          { id: 'default', name: 'Personal', loggedIn: true },
          { id: 'work', name: 'Work', loggedIn: false }
        ],
        usage: {
          default: {
            profileId: 'default',
            loggedIn: true,
            account: { email: 'me@example.com', subscriptionType: 'Max' },
            sevenDay: { utilization: 69, resetsAt: NOW + 3_600_000 },
            updatedAt: NOW,
            refreshing: false
          }
        }
      })
    )
    expect(d.usage.map((u) => [u.label, u.plan, u.state, u.bars.map((b) => [b.label, b.percent])])).toEqual([
      ['Personal', 'Max', 'ready', [['Weekly (7 day)', 69]]],
      ['Work', null, 'not-logged-in', []]
    ])
  })
})

describe('dashboard: now building', () => {
  it('lists active features with the status of the sessions open in their workspaces', () => {
    const d = dashboard(
      input({
        hosted: [hosted('run', 'running', 'mm')],
        statuses: [status('run', 'running', 10)],
        board: {
          repoGroups: [
            {
              repoGroupKey: 'key-mmorpg',
              repoName: 'mmorpg',
              features: [
                {
                  name: 'combat',
                  state: 'active',
                  progress: { done: 0, total: 1, lastNote: null },
                  lastActivity: NOW - 60_000,
                  tickets: [],
                  sightings: [{ workspaceId: 'mm', worktreeTag: 'shard-2', specPath: null, progressPath: null, lastActivity: NOW - 60_000 }]
                }
              ]
            }
          ]
        }
      })
    )
    expect(d.nowBuilding.rows.map((r) => [r.featureName, r.status, r.worktreeTag])).toEqual([['combat', 'running', 'shard-2']])
  })
})

describe('dashboard: empty', () => {
  it('has every section empty when nothing is going on', () => {
    const d = dashboard(input({ hosted: [hosted('idle', 'idle')], observed: [observed('q', 'quiet', 'quiet')] }))
    expect([d.yourTurn, d.nowBuilding.rows, d.nowBuilding.hidden, d.live, d.usage]).toEqual([[], [], [], [], []])
  })
})

describe('dashboard: accounts', () => {
  const ACCOUNTS: Account[] = [
    { profileId: 'default', name: 'a@home.com', plan: 'Max', label: 'a@home.com · Max', email: null },
    { profileId: 'p-work', name: 'Work', plan: 'Team', label: 'Work · Team', email: null }
  ]
  const WS = [workspace('wk', 'work-repo', '', 'p-work'), ...WORKSPACES]
  const active = (name: string, workspaceId: string, at: number): BoardFeature => ({
    name,
    state: 'active',
    progress: { done: 0, total: 1, lastNote: null },
    lastActivity: at,
    tickets: [],
    sightings: [{ workspaceId, worktreeTag: '', specPath: null, progressPath: null, lastActivity: at }]
  })
  const d = dashboard(
    input({
      workspaces: WS,
      accounts: ACCOUNTS,
      hosted: [hosted('w', 'work waits longest', 'wk'), hosted('h', 'home waits', 'cc'), hosted('wr', 'work running', 'wk'), hosted('hr', 'home running', 'mm')],
      statuses: [status('w', 'your-turn', 100), status('h', 'needs-approval', 200), status('wr', 'running', 900), status('hr', 'running', 300)],
      board: {
        repoGroups: [
          { repoGroupKey: 'key-work-repo', repoName: 'work-repo', features: [active('payroll', 'wk', NOW - 1_000)] },
          { repoGroupKey: 'key-mmorpg', repoName: 'mmorpg', features: [active('combat', 'mm', NOW - 60_000)] }
        ]
      }
    })
  )

  it('orders Live sessions by account, newest first within each', () => {
    expect(d.live.map((c) => c.row.title)).toEqual(['home running', 'home waits', 'work running', 'work waits longest'])
  })

  it("orders Now building by account, a feature's account being that of its repo's workspace", () => {
    expect(d.nowBuilding.rows.map((r) => r.featureName)).toEqual(['combat', 'payroll'])
  })

  it('tags every row with its account', () => {
    expect(d.accountTags['hosted:w']).toBe('Work · Team')
    expect(d.accountTags['hosted:hr']).toBe('a@home.com · Max')
    expect(d.accountTags['key-work-repo/payroll']).toBe('Work · Team')
  })

  it('shows no tags when there is only one account', () => {
    const one = dashboard(input({ accounts: ACCOUNTS.slice(0, 1), hosted: [hosted('h', 'home', 'cc')], statuses: [status('h', 'your-turn', 1)] }))
    expect(one.accountTags).toEqual({})
  })
})

describe('dashboard: chat drawer', () => {
  it("is the drawer session's row, even once it has gone idle, tagged with its account", () => {
    const ACCOUNTS: Account[] = [
      { profileId: 'default', name: 'a@home.com', plan: 'Max', label: 'a@home.com · Max', email: null },
      { profileId: 'p-work', name: 'Work', plan: 'Team', label: 'Work · Team', email: null }
    ]
    const d = dashboard(
      input({
        workspaces: [workspace('wk', 'work-repo', 'wt-1', 'p-work'), ...WORKSPACES],
        accounts: ACCOUNTS,
        hosted: [hosted('quiet', 'went idle', 'wk'), hosted('h', 'home waits')],
        statuses: [status('h', 'your-turn', 1)],
        drawerPaneId: 'quiet'
      })
    )
    expect([d.drawer?.title, d.drawer?.status, d.drawer?.workspace.worktreeTag]).toEqual(['went idle', 'idle', 'wt-1'])
    expect(d.accountTags['hosted:quiet']).toBe('Work · Team')
  })

  it('is null while the drawer is closed or its session is gone', () => {
    expect(dashboard(input({ hosted: [hosted('h', 'home')] })).drawer).toBeNull()
    expect(dashboard(input({ hosted: [hosted('h', 'home')], drawerPaneId: 'gone' })).drawer).toBeNull()
  })
})
