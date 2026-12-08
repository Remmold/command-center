import { CircleDot, GitCommitHorizontal } from 'lucide-react'
import type { TodayEntry } from '../../state/todayFeed'
import { Badge } from '../ui/Badge'
import { ListItem, ListRowMeta } from '../ui/ListRow'
import { Panel } from '../ui/Panel'

const clock = (at: number): string => new Date(at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })

/** What moved today: work stream changes and the last 6 hours' commits in the worktrees with a session open. */
export function TodayPanel({ entries }: { entries: readonly TodayEntry[] }) {
  return (
    <Panel title="Today" count={entries.length} empty="No stream changes or commits yet today" boxed>
      <ul aria-label="Today">
        {entries.map((e) => (
          <ListItem key={e.key} alignWithRows tooltip={`${e.kind === 'commit' ? 'Commit' : 'Stream change'} · ${e.tag}\n${e.text}`}>
            <ListRowMeta>{clock(e.at)}</ListRowMeta>
            {e.kind === 'commit' ? (
              <GitCommitHorizontal size={12} strokeWidth={2} aria-label="Commit" className="shrink-0 text-muted" />
            ) : (
              <CircleDot size={12} strokeWidth={2} aria-label="Stream change" className="shrink-0 text-muted" />
            )}
            {e.tag && <Badge>{e.tag}</Badge>}
            <span className="min-w-0 flex-1 truncate">{e.text}</span>
          </ListItem>
        ))}
      </ul>
    </Panel>
  )
}
