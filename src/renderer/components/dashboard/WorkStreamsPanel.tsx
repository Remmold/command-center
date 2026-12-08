import type { KeyboardEvent, MouseEvent } from 'react'
import { timeAgo } from '../../state/nowBuilding'
import { openInDrawer } from '../../state/sessionNavigation'
import { whereParts, type StreamRow } from '../../state/workStreams'
import { openServer } from '../ServerLink'
import { Badge } from '../ui/Badge'
import { Panel } from '../ui/Panel'

interface Props {
  rows: readonly StreamRow[]
  now: number
  drawerPane: string | null
}

const COLUMNS = [
  { label: 'Stream', width: 'w-[18%]' },
  { label: 'Where', width: 'w-[17%]' },
  { label: 'State', width: 'w-[11%]' },
  { label: 'Now', width: 'w-[20%]' },
  { label: 'Next', width: 'w-[16%]' },
  { label: 'Waiting on', width: 'w-[9%]' },
  { label: 'Updated', width: 'w-[9%]' }
] as const

/** Every work stream the sessions publish, across all projects, most urgent first. */
export function WorkStreamsPanel({ rows, now, drawerPane }: Props) {
  return (
    <Panel title="Work streams" count={rows.length} empty="No work streams yet. Sessions publish theirs with a work-status block." boxed>
      <table aria-label="Work streams" className="w-full table-fixed text-xs">
        <thead>
          <tr className="text-left text-[10px] uppercase tracking-wide text-muted">
            {COLUMNS.map((c) => (
              <th key={c.label} scope="col" className={`${c.width} px-2 pb-1 font-semibold first:pl-3`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <StreamTableRow key={r.stream.key} r={r} now={now} selected={r.row !== null && r.row.paneId === drawerPane} />
          ))}
        </tbody>
      </table>
    </Panel>
  )
}

function stateTone(r: StreamRow): 'waiting' | 'warning' | 'muted' | 'neutral' {
  if (r.waitingOnYou) return 'waiting'
  const state = r.stream.state?.toLowerCase()
  if (state === 'blocked') return 'warning'
  return state === 'done' ? 'muted' : 'neutral'
}

function Cell({ text, muted = false }: { text?: string; muted?: boolean }) {
  return (
    <td title={text} className={`truncate px-2 py-1 ${muted ? 'text-muted' : ''}`}>
      {text}
    </td>
  )
}

function Where({ where }: { where?: string }) {
  if (!where) return <td />
  const openUrl = (e: MouseEvent, url: string): void => {
    e.stopPropagation()
    void openServer(url)
  }
  return (
    <td title={where} className="truncate px-2 py-1 text-muted">
      {whereParts(where).map((part, i) =>
        part.kind === 'text' ? (
          <span key={i}>{part.text}</span>
        ) : (
          <button key={i} type="button" title={`Open ${part.url} in the browser`} onClick={(e) => openUrl(e, part.url)} className="text-link hover:underline">
            {part.url.replace(/^https?:\/\//, '')}
          </button>
        )
      )}
    </td>
  )
}

function StreamTableRow({ r, now, selected }: { r: StreamRow; now: number; selected: boolean }) {
  const { stream, row } = r
  const open = (): void => {
    if (row) openInDrawer(row.paneId)
  }
  const onKeyDown = (e: KeyboardEvent): void => {
    if (e.target !== e.currentTarget) return
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault()
      open()
    }
  }
  const look = selected ? 'bg-list-selected' : row ? 'cursor-pointer hover:bg-list-hover' : ''
  const tag = row?.workspace.worktreeTag || stream.updatedBy.repoName
  return (
    <tr
      onClick={open}
      onKeyDown={onKeyDown}
      tabIndex={row ? 0 : undefined}
      aria-current={selected || undefined}
      title={row ? `Open ${row.title}, which last updated this stream` : 'The session that last updated this stream is closed'}
      className={`align-top focus-visible:bg-list-hover focus-visible:outline-none ${look} ${r.stale ? 'opacity-60' : ''}`}
    >
      <td className="truncate py-1 pl-3 pr-2">
        <span className="flex min-w-0 items-center gap-1.5">
          {tag && <Badge>{tag}</Badge>}
          <span className="min-w-0 truncate font-medium text-fg" title={stream.name}>
            {stream.name}
          </span>
          {r.stale && <Badge tone="quiet" tooltip="Not updated for a day">stale</Badge>}
        </span>
        {!row && <span className="block text-[10px] text-faint">session closed</span>}
      </td>
      <Where where={stream.where} />
      <td className="px-2 py-1">{stream.state && <Badge tone={stateTone(r)}>{stream.state}</Badge>}</td>
      <Cell text={stream.now} />
      <Cell text={stream.next} muted />
      <Cell text={stream.waiting} muted />
      <td className="truncate px-2 py-1 text-[10px] tabular-nums text-muted">{timeAgo(stream.updatedAt, now)}</td>
    </tr>
  )
}
