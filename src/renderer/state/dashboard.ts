import type { ApprovalRequest } from '../../shared/approval'
import type { ChatItem } from '../../shared/chatItems'
import type { RecentCommit, StreamChange, WorkStream } from '../../shared/workBoard'
import { DEFAULT_PROFILE_ID, type BoardModel, type SessionStatus } from '../../shared/types'
import { nowBuilding, type NowBuilding } from './nowBuilding'
import { sessionList, type HostedRow, type SessionGroupId, type SessionListInput, type SessionRow } from './sessionList'
import type { ProfileUsage } from '../../shared/types'
import { usageEntries, type UsageEntriesInput, type UsageEntry } from './usageModel'
import { accountOf, accountRank, repoAccounts, type Account } from './accounts'
import { plainText } from './plainText'
import { approvalLines } from './dashboardApprovals'
import { lastAssistantMarkdown, yourTurnSteps } from './yourTurn'
import { yourTurnGroups, type TurnGroup } from './yourTurnAsks'
import { streamRows, type StreamRow } from './workStreams'
import { todayFeed, type TodayEntry } from './todayFeed'

export interface ObservedTail {
  workspaceId: string
  sessionId: string
  items: readonly ChatItem[]
}

export interface DashboardInput extends Omit<SessionListInput, 'search'> {
  board: BoardModel
  profiles: UsageEntriesInput['profiles']
  usage: Readonly<Record<string, ProfileUsage>>
  /** Hosted chat items by pane id. */
  chatItems: Readonly<Record<string, readonly ChatItem[]>>
  /** Items of the one observed session being followed, if any. */
  observedTail: ObservedTail | null
  now: number
  /** Settings order; rows are grouped by these. */
  accounts?: readonly Account[]
  /** The hosted session in the chat drawer, if any. */
  drawerPaneId?: string | null
  /** The work board's streams. */
  streams?: readonly WorkStream[]
  /** Open approval requests by pane id. */
  approvals?: Readonly<Record<string, readonly ApprovalRequest[]>>
  /** When each session's chat was last on screen, by pane id. */
  openedAt?: Readonly<Record<string, number>>
  testFlowsFolder?: string
  /** The work board's change log, oldest first. */
  changes?: readonly StreamChange[]
  commits?: readonly RecentCommit[]
}

export interface LiveCard {
  row: SessionRow
  /** Epoch ms of the session's last status change or transcript write. */
  lastEventAt: number
  /** The last assistant text as one plain-text line; null when there is none to show. */
  snippet: string | null
  /** A Your turn session's "TL;DR — your turn" steps from its last reply; empty otherwise. */
  steps: readonly string[]
}

export interface Dashboard {
  yourTurn: TurnGroup[]
  workStreams: StreamRow[]
  today: TodayEntry[]
  nowBuilding: NowBuilding
  live: LiveCard[]
  /** The chat drawer's session, whatever its status; null while the drawer is closed or its session is gone. */
  drawer: HostedRow | null
  usage: UsageEntry[]
  /** Account label by row key (session rows and Now building rows); empty with a single account. */
  accountTags: Readonly<Record<string, string>>
}

const SNIPPET_MAX = 300

function snippetOf(markdown: string | null): string | null {
  if (markdown === null) return null
  const text = plainText(markdown)
  return text.length > SNIPPET_MAX ? `${text.slice(0, SNIPPET_MAX)}…` : text
}

function stepsOf(row: SessionRow, markdown: string | null): readonly string[] {
  return row.kind === 'hosted' && row.status === 'your-turn' && markdown !== null ? yourTurnSteps(markdown) : []
}

function itemsOf(row: SessionRow, input: DashboardInput): readonly ChatItem[] | undefined {
  if (row.kind === 'hosted') return input.chatItems[row.paneId]
  const tail = input.observedTail
  return tail?.workspaceId === row.workspace.id && tail.sessionId === row.sessionId ? tail.items : undefined
}

function liveCard(row: SessionRow, input: DashboardInput): LiveCard {
  const markdown = lastAssistantMarkdown(itemsOf(row, input))
  return {
    row,
    lastEventAt: row.kind === 'hosted' ? row.statusSince : row.lastActivityAt,
    snippet: snippetOf(markdown),
    steps: stepsOf(row, markdown)
  }
}

function statusesByWorkspace(input: DashboardInput): Record<string, SessionStatus[]> {
  const byPane = new Map(input.statuses.map((e) => [e.paneId, e.status]))
  const out: Record<string, SessionStatus[]> = {}
  for (const h of input.hosted) (out[h.workspaceId] ??= []).push(byPane.get(h.paneId) ?? 'idle')
  return out
}

/** Stable, so each account keeps the order its rows already had. */
function byAccount<T>(items: readonly T[], profileOf: (item: T) => string, rank: (profileId: string) => number): T[] {
  return items
    .map((item, i) => ({ item, i, r: rank(profileOf(item)) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.item)
}

function accountTagsOf(rows: readonly SessionRow[], building: NowBuilding, accounts: readonly Account[], byRepo: Record<string, Account>): Record<string, string> {
  if (accounts.length < 2) return {}
  const tags: Record<string, string> = {}
  for (const row of rows) tags[row.key] = accountOf(accounts, row.workspace.profileId).label
  for (const row of [...building.rows, ...building.hidden]) tags[row.key] = (byRepo[row.repoGroupKey] ?? accounts[0]).label
  return tags
}

export function dashboard(input: DashboardInput): Dashboard {
  const accounts = input.accounts ?? []
  const rank = accountRank(accounts)
  const byRepo = repoAccounts(input.workspaces, accounts)
  const repoProfile = (key: string) => (byRepo[key] ?? accounts[0])?.profileId ?? DEFAULT_PROFILE_ID
  const rowProfile = (row: SessionRow) => row.workspace.profileId
  const groups = sessionList({ ...input, search: '' })
  const rowsOf = (id: SessionGroupId) => groups.find((g) => g.id === id)?.rows ?? []
  const hostedRows = groups.flatMap((g) => g.rows).filter((r): r is HostedRow => r.kind === 'hosted')
  const yourTurn = yourTurnGroups({
    streams: input.streams ?? [],
    approvals: approvalLines(input.approvals ?? {}, (paneId) => hostedRows.find((r) => r.paneId === paneId)?.workspace.path),
    rows: hostedRows,
    chatItems: input.chatItems,
    openedAt: input.openedAt ?? {},
    testFlowsFolder: input.testFlowsFolder ?? ''
  })
  const live = byAccount(
    [
      ...rowsOf('needs-you'),
      ...rowsOf('running'),
      ...rowsOf('in-vscode').filter((r) => r.kind === 'observed' && r.status === 'live')
    ]
      .map((row) => liveCard(row, input))
      .sort((a, b) => b.lastEventAt - a.lastEventAt),
    (c) => rowProfile(c.row),
    rank
  )
  const drawer = hostedRows.find((r) => r.paneId === input.drawerPaneId) ?? null
  const building = nowBuilding({
    model: input.board,
    statuses: statusesByWorkspace(input),
    now: input.now
  })
  const nowBuildingByAccount: NowBuilding = {
    ...building,
    rows: byAccount(building.rows, (r) => repoProfile(r.repoGroupKey), rank),
    hidden: byAccount(building.hidden, (r) => repoProfile(r.repoGroupKey), rank)
  }
  const askRows = yourTurn.flatMap((g) => g.asks.flatMap((a) => (a.row ? [a.row] : [])))
  const workStreams = streamRows(input.streams ?? [], hostedRows, input.now)
  return {
    yourTurn,
    workStreams,
    today: todayFeed({ changes: input.changes ?? [], commits: input.commits ?? [], workspaces: input.workspaces, now: input.now }),
    live,
    drawer,
    nowBuilding: nowBuildingByAccount,
    usage: usageEntries({ profiles: input.profiles, usage: input.usage, activeProfileId: null, now: input.now }),
    accountTags: accountTagsOf([...askRows, ...workStreams.flatMap((s) => (s.row ? [s.row] : [])), ...live.map((c) => c.row), ...(drawer ? [drawer] : [])], nowBuildingByAccount, accounts, byRepo)
  }
}
