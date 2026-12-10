import { Check, FlaskConical, Inbox, MessageSquare, X } from 'lucide-react'
import { APPROVALS_SHORTCUT } from '../../hooks/useKeyboardShortcuts'
import { useApprovalInboxStore } from '../../state/approvalInboxStore'
import { useChatMediaStore } from '../../state/chatMediaStore'
import { elapsed } from '../../state/nowBuilding'
import { openInDrawer } from '../../state/sessionNavigation'
import { sendToChat } from '../../state/startRequests'
import { useToastStore } from '../../state/toastStore'
import type { TurnAsk, TurnGroup } from '../../state/yourTurnAsks'
import { AccountTag } from '../AccountTag'
import { RepoIcon } from '../RepoIcon'
import { Badge } from '../ui/Badge'
import { IconButton } from '../ui/IconButton'
import { ListRow, ListRowLines, ListRowMeta, ListRowText } from '../ui/ListRow'
import { Panel } from '../ui/Panel'
import { SectionLabel } from '../ui/SectionLabel'

interface Props {
  groups: readonly TurnGroup[]
  now: number
  /** Account label by session row key; empty with a single account. */
  accountTags: Readonly<Record<string, string>>
  drawerPane: string | null
}

/** Everything waiting on the user, grouped by what it asks for. */
export function YourTurnPanel({ groups, now, accountTags, drawerPane }: Props) {
  const count = groups.reduce((n, g) => n + g.asks.length, 0)
  return (
    <Panel title="Your turn" count={count} empty="Nobody is waiting on you" boxed>
      {groups.map((group) => (
        <div key={group.kind} role="group" aria-label={group.label}>
          <div className="px-3 pb-0.5 pt-1.5">
            <SectionLabel>{group.label}</SectionLabel>
          </div>
          <ul>
            {group.asks.map((ask) => (
              <AskRow key={ask.key} ask={ask} now={now} account={ask.row ? accountTags[ask.row.key] : undefined} selected={ask.paneId === drawerPane} />
            ))}
          </ul>
        </div>
      ))}
    </Panel>
  )
}

function sendDone(ask: TurnAsk): void {
  if (!ask.row || ask.done === null) return
  const { title, paneId } = ask.row
  const text = ask.done
  void sendToChat(paneId, text).then((reached) => useToastStore.getState().show(reached ? `Sent “${text}” to ${title}` : `Could not reach ${title}`))
}

function openTestFlow(paneId: string): void {
  if (openInDrawer(paneId)) useChatMediaStore.getState().setTab(paneId, 'test')
}

function openInApprovals(ask: TurnAsk): void {
  const inbox = useApprovalInboxStore.getState()
  inbox.show(ask.paneId)
  if (ask.requestId) inbox.select(ask.requestId)
}

function AskActions({ ask }: { ask: TurnAsk }) {
  const { row, streamKey } = ask
  return (
    <>
      {row && <RowActions ask={{ ...ask, row }} />}
      {streamKey !== undefined && (
        <IconButton label="Dismiss" tooltip="Remove this ask; it comes back if the session asks again" onClick={() => window.api.workBoard.dismiss(streamKey, ask.text)}>
          <X size={14} strokeWidth={2} />
        </IconButton>
      )}
    </>
  )
}

function RowActions({ ask }: { ask: TurnAsk & { row: NonNullable<TurnAsk['row']> } }) {
  const paneId = ask.row.paneId
  return (
    <>
      {ask.testFlow && (
        <IconButton label="Open test flow" tooltip="Open this session's test flow" onClick={() => openTestFlow(paneId)}>
          <FlaskConical size={14} strokeWidth={2} />
        </IconButton>
      )}
      {ask.requestId && (
        <IconButton label="Open in approvals" tooltip={`Open in approvals (${APPROVALS_SHORTCUT})`} onClick={() => openInApprovals(ask)}>
          <Inbox size={14} strokeWidth={2} />
        </IconButton>
      )}
      {ask.done !== null && (
        <IconButton label="Done" tooltip={`Send “${ask.done}” to ${ask.row.title}`} onClick={() => sendDone(ask)}>
          <Check size={14} strokeWidth={2} />
        </IconButton>
      )}
      <IconButton label="Open chat" tooltip={`Open ${ask.row.title} here`} onClick={() => openInDrawer(paneId)}>
        <MessageSquare size={14} strokeWidth={2} />
      </IconButton>
    </>
  )
}

function AskRow({ ask, now, account, selected }: { ask: TurnAsk; now: number; account?: string; selected: boolean }) {
  const { row } = ask
  const waited = elapsed(ask.since, now)
  const where = [ask.stream, row?.title ?? 'session closed', ask.repoName].filter(Boolean).join(' · ')
  return (
    <ListRow
      onClick={() => row && openInDrawer(row.paneId)}
      active={selected}
      disabled={!row}
      tooltip={[ask.text, where, ask.source === 'guessed' ? 'Guessed from the last reply' : ''].filter(Boolean).join('\n')}
      actions={row || ask.streamKey !== undefined ? <AskActions ask={ask} /> : undefined}
    >
      <span className={`flex min-w-0 flex-1 items-center gap-2 ${ask.seen ? 'opacity-60' : ''}`}>
        {row && <RepoIcon repoGroupKey={row.workspace.repoGroupKey} repoName={row.workspace.repoName} size="sm" />}
        {row?.workspace.worktreeTag && <Badge>{row.workspace.worktreeTag}</Badge>}
        <ListRowLines
          primary={
            <>
              <ListRowText primary={ask.text} />
              {ask.source === 'guessed' && (
                <Badge tone="quiet" tooltip="Sorted from the session's TL;DR steps; it wrote no status block">
                  guessed
                </Badge>
              )}
            </>
          }
          secondary={<span className="min-w-0 truncate">{where}</span>}
        />
        <AccountTag label={account} />
        <ListRowMeta>{waited ? `waiting ${waited}` : 'just now'}</ListRowMeta>
      </span>
    </ListRow>
  )
}
