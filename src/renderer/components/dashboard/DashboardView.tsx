import { OBSERVED_STATUS_LABEL } from '../../../shared/types'
import { useMinuteClock } from '../../hooks/useMinuteClock'
import type { LiveCard } from '../../state/dashboard'
import { timeAgo } from '../../state/nowBuilding'
import { openInDrawer } from '../../state/sessionNavigation'
import type { SessionRow } from '../../state/sessionList'
import { useDashboard } from '../../state/useDashboard'
import { stepsLine } from '../../state/yourTurn'
import { openRow } from '../../state/workSessions'
import { AccountTag } from '../AccountTag'
import { RepoIcon } from '../RepoIcon'
import { Badge } from '../ui/Badge'
import { Card, CardGrid, CardMeta, CardMetaText, CardNote, CardTitle } from '../ui/Card'
import { Page, PageBody } from '../ui/Page'
import { Panel } from '../ui/Panel'
import { StatusTag } from '../ui/StatusDot'
import { DrawerHost } from '../ui/Drawer'
import { ApprovalsPanel } from './ApprovalsPanel'
import { ChatDrawer } from './ChatDrawer'
import { VsCodeAccountsNotice } from './VsCodeAccountsNotice'
import { TodayPanel } from './TodayPanel'
import { WorkStreamsPanel } from './WorkStreamsPanel'
import { YourTurnPanel } from './YourTurnPanel'

export function DashboardView() {
  const now = useMinuteClock()
  const dash = useDashboard(now)
  const drawerPane = dash.drawer?.paneId ?? null

  return (
    <DrawerHost>
      <div className="min-h-0 min-w-0 flex-1">
        <Page label="Dashboard">
          <PageBody>
            <VsCodeAccountsNotice />
            <ApprovalsPanel now={now} />
            <YourTurnPanel groups={dash.yourTurn} now={now} accountTags={dash.accountTags} drawerPane={drawerPane} />
            <WorkStreamsPanel rows={dash.workStreams} now={now} drawerPane={drawerPane} />
            <TodayPanel entries={dash.today} />
            <Panel title="Live sessions" count={dash.live.length} empty="No live sessions">
              <CardGrid label="Live sessions">
                {dash.live.map((card) => (
                  <LiveSessionCard
                    key={card.row.key}
                    card={card}
                    now={now}
                    account={dash.accountTags[card.row.key]}
                    selected={card.row.kind === 'hosted' && card.row.paneId === drawerPane}
                  />
                ))}
              </CardGrid>
            </Panel>
          </PageBody>
        </Page>
      </div>
      {dash.drawer && <ChatDrawer row={dash.drawer} account={dash.accountTags[dash.drawer.key]} />}
    </DrawerHost>
  )
}

function WorktreeTag({ row }: { row: SessionRow }) {
  return row.workspace.worktreeTag ? <Badge>{row.workspace.worktreeTag}</Badge> : null
}

function snippetOf({ row, snippet, steps }: LiveCard): string {
  if (steps.length > 0) return stepsLine(steps)
  if (snippet) return snippet
  return row.kind === 'observed' ? `in VS Code · ${OBSERVED_STATUS_LABEL[row.status].toLowerCase()}` : 'No reply yet'
}

function LiveSessionCard({ card, now, account, selected }: { card: LiveCard; now: number; account?: string; selected: boolean }) {
  const { row } = card
  return (
    <Card
      surface="widget"
      onClick={() => (row.kind === 'hosted' ? openInDrawer(row.paneId) : openRow(row))}
      selected={selected}
      tooltip={row.kind === 'hosted' ? `Open ${row.title} here` : `Open ${row.title} in Work`}
    >
      <CardMeta>
        <RepoIcon repoGroupKey={row.workspace.repoGroupKey} repoName={row.workspace.repoName} size="sm" />
        <WorktreeTag row={row} />
        <CardMetaText trailing={timeAgo(card.lastEventAt, now)}>{row.repoName}</CardMetaText>
        <AccountTag label={account} />
        <StatusTag status={row.status} />
      </CardMeta>
      <CardTitle>{row.title}</CardTitle>
      <CardNote>{snippetOf(card)}</CardNote>
    </Card>
  )
}
