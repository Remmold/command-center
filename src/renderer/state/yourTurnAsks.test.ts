import { describe, expect, it } from 'vitest'
import type { ApprovalRequest } from '../../shared/approval'
import type { ChatItem } from '../../shared/chatItems'
import type { SessionStatus, Workspace } from '../../shared/types'
import type { WorkStream } from '../../shared/workBoard'
import { approvalLines } from './dashboardApprovals'
import type { HostedRow } from './sessionList'
import { publishedSinceUser, yourTurnGroups, type YourTurnInput } from './yourTurnAsks'

const WORKSPACE: Workspace = {
  id: 'cc',
  name: 'command-center',
  path: 'C:/src/cc',
  createdAt: 0,
  profileId: 'default',
  repoGroupKey: 'key-cc',
  repoName: 'command-center',
  worktreeTag: ''
}

const row = (paneId: string, status: SessionStatus = 'running', statusSince = 0): HostedRow => ({
  kind: 'hosted',
  key: `hosted:${paneId}`,
  paneId,
  workspace: WORKSPACE,
  repoName: 'command-center',
  title: `chat ${paneId}`,
  lastActivityAt: 0,
  placeId: `pane:${paneId}`,
  status,
  statusSince
})

const stream = (name: string, paneId: string, asks: WorkStream['asks']): WorkStream => ({
  key: name.toLowerCase(),
  name,
  asks,
  updatedAt: 0,
  updatedBy: { paneId, sessionId: null, cwd: 'C:/src/cc', repoName: 'cc-from-board' }
})

const request = (requestId: string, paneId: string, toolName: string, input: Record<string, unknown>, raisedAt: number): ApprovalRequest => ({
  requestId,
  paneId,
  toolName,
  input,
  suggestions: [],
  raisedAt
})

const user = (id: string): ChatItem => ({ kind: 'user', id, text: 'go on' })
const reply = (id: string, text: string): ChatItem => ({
  kind: 'assistant',
  id,
  content: [{ type: 'text', text }],
  raw: { type: 'assistant', message: { role: 'assistant', content: [] } } as never
})
const writeFlow = (id: string): ChatItem => ({
  kind: 'assistant',
  id,
  content: [{ type: 'tool_use', id: 't', name: 'Write', input: { file_path: 'C:\\projects\\test-flows\\cc\\feature.md' } }],
  raw: { type: 'assistant', message: { role: 'assistant', content: [] } } as never
})

const BLOCK = '````work-status\nstream: s\nstate: building\n````'
const TLDR = 'Fixed.\n\n### TL;DR — your turn\n\n1. Restart pnpm dev\n2. Tell Anna it is merged'

function input(over: Partial<YourTurnInput> = {}): YourTurnInput {
  return { streams: [], approvals: [], rows: [], chatItems: {}, openedAt: {}, testFlowsFolder: 'C:\\projects\\test-flows', ...over }
}

const shape = (groups: ReturnType<typeof yourTurnGroups>) => groups.map((g) => [g.label, g.asks.map((a) => a.text)])

describe('yourTurnGroups', () => {
  it('groups board asks by kind in the fixed order and leaves empty groups out', () => {
    const groups = yourTurnGroups(
      input({
        rows: [row('a')],
        streams: [
          stream('#1331 card', 'a', [
            { kind: 'reply', text: 'Say which colour', firstSeenAt: 1 },
            { kind: 'tell', text: 'Tell Jozelle', firstSeenAt: 1 },
            { kind: 'test', text: 'Retest port 4175', firstSeenAt: 1 },
            { kind: 'approve', text: 'Approve the spec', firstSeenAt: 1 }
          ])
        ]
      })
    )
    expect(shape(groups)).toEqual([
      ['Approve', ['Approve the spec']],
      ['Test', ['Retest port 4175']],
      ['Tell', ['Tell Jozelle']],
      ['Reply', ['Say which colour']]
    ])
    const tell = groups[2].asks[0]
    expect([tell.source, tell.stream, tell.row?.title, tell.done, tell.since]).toEqual(['board', '#1331 card', 'chat a', 'Done: Tell Jozelle', 1])
  })

  it("keeps a closed session's asks without Done, named by the board's repo", () => {
    const [group] = yourTurnGroups(input({ streams: [stream('s', 'gone', [{ kind: 'tell', text: 'Tell Anna', firstSeenAt: 1 }])] }))
    expect([group.asks[0].row, group.asks[0].done, group.asks[0].repoName]).toEqual([null, null, 'cc-from-board'])
  })

  it('files tool approvals and plans under Approve and questions under Answer, without Done', () => {
    const lines = approvalLines(
      {
        a: [
          request('r1', 'a', 'Bash', { command: 'pnpm test' }, 10),
          request('r2', 'a', 'ExitPlanMode', { plan: 'x' }, 20),
          request('r3', 'a', 'AskUserQuestion', { questions: [{ question: 'Which port?' }] }, 30)
        ]
      },
      () => 'C:/src/cc'
    )
    const groups = yourTurnGroups(input({ rows: [row('a', 'needs-approval')], approvals: lines }))
    expect(shape(groups)).toEqual([
      ['Approve', ['Bash: pnpm test', 'Approve the plan']],
      ['Answer', ['Which port?']]
    ])
    expect(groups.flatMap((g) => g.asks.map((a) => [a.source, a.requestId, a.done]))).toEqual([
      ['app', 'r1', null],
      ['app', 'r2', null],
      ['app', 'r3', null]
    ])
  })

  it("sorts a Your turn session's TL;DR steps by keywords and marks them guessed", () => {
    const groups = yourTurnGroups(input({ rows: [row('a', 'your-turn', 5)], chatItems: { a: [reply('r', TLDR)] } }))
    expect(shape(groups)).toEqual([
      ['Tell', ['Tell Anna it is merged']],
      ['Run', ['Restart pnpm dev']]
    ])
    expect(groups.flatMap((g) => g.asks.map((a) => [a.source, a.done, a.since]))).toEqual([
      ['guessed', 'Done: Tell Anna it is merged', 5],
      ['guessed', 'Done: Restart pnpm dev', 5]
    ])
  })

  it('guesses nothing for a session that published a block since the user last wrote, or one not on Your turn', () => {
    const published = [user('u'), reply('r', `${TLDR}\n\n${BLOCK}`)]
    expect(yourTurnGroups(input({ rows: [row('a', 'your-turn')], chatItems: { a: published } }))).toEqual([])
    expect(yourTurnGroups(input({ rows: [row('a', 'running')], chatItems: { a: [reply('r', TLDR)] } }))).toEqual([])
  })

  it('gives a Your turn session without steps one Reply ask from its last line, without Done', () => {
    const groups = yourTurnGroups(input({ rows: [row('a', 'your-turn')], chatItems: { a: [reply('r', 'Fixed it.\n\nShould I also **ship** it?')] } }))
    expect(groups.flatMap((g) => g.asks.map((a) => [g.kind, a.text, a.done]))).toEqual([['reply', 'Should I also ship it?', null]])
  })

  it('puts unseen asks first and dims those that appeared before the chat was last on screen', () => {
    const groups = yourTurnGroups(
      input({
        rows: [row('old'), row('new')],
        streams: [
          stream('one', 'old', [{ kind: 'tell', text: 'seen, oldest', firstSeenAt: 1 }]),
          stream('two', 'new', [{ kind: 'tell', text: 'unseen, newer', firstSeenAt: 50 }]),
          stream('three', 'new', [{ kind: 'tell', text: 'unseen, newest', firstSeenAt: 60 }])
        ],
        openedAt: { old: 10, new: 40 }
      })
    )
    expect(groups[0].asks.map((a) => [a.text, a.seen])).toEqual([
      ['unseen, newer', false],
      ['unseen, newest', false],
      ['seen, oldest', true]
    ])
  })

  it('offers the test flow on a Test ask only when its session wrote one', () => {
    const streams = [stream('s', 'a', [{ kind: 'test', text: 'Test it', firstSeenAt: 1 }]), stream('t', 'b', [{ kind: 'test', text: 'Test that', firstSeenAt: 1 }])]
    const groups = yourTurnGroups(input({ rows: [row('a'), row('b')], streams, chatItems: { a: [writeFlow('w')] } }))
    expect(groups[0].asks.map((a) => [a.text, a.testFlow])).toEqual([
      ['Test it', true],
      ['Test that', false]
    ])
  })
})

describe('publishedSinceUser', () => {
  it('looks only at replies after the last user message', () => {
    expect(publishedSinceUser([reply('a', BLOCK), user('u'), reply('b', 'no block')])).toBe(false)
    expect(publishedSinceUser([user('u'), reply('b', BLOCK)])).toBe(true)
    expect(publishedSinceUser([user('u'), reply('b', '````work-status\nstate: done\n````')])).toBe(false)
  })
})
