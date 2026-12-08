import type { Workspace } from '../../shared/types'
import type { RecentCommit, StreamChange } from '../../shared/workBoard'

export const TODAY_MAX = 40

export interface TodayEntry {
  key: string
  at: number
  kind: 'change' | 'commit'
  /** The stream's name for a change; the worktree tag, else the repo name, for a commit. */
  tag: string
  text: string
}

export interface TodayInput {
  changes: readonly StreamChange[]
  commits: readonly RecentCommit[]
  workspaces: readonly Workspace[]
  now: number
}

function startOfDay(now: number): number {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

function changeText(change: StreamChange): string {
  if (change.field === 'created') return change.to ? `started · ${change.to}` : 'started'
  if (change.field === 'state') return `${change.from ?? 'no state'} → ${change.to ?? 'no state'}`
  return change.to ?? ''
}

/**
 * Today's stream changes and the recent commits, newest first, at most `TODAY_MAX`. A commit two worktrees share (the
 * same sha) shows once.
 */
export function todayFeed({ changes, commits, workspaces, now }: TodayInput): TodayEntry[] {
  const since = startOfDay(now)
  const byId = new Map(workspaces.map((w) => [w.id, w]))
  const entries: TodayEntry[] = changes
    .filter((c) => c.at >= since)
    .map((c, i) => ({ key: `change:${c.key}:${c.at}:${c.field}:${i}`, at: c.at, kind: 'change', tag: c.stream, text: changeText(c) }))
  const shas = new Set<string>()
  for (const c of commits) {
    if (shas.has(c.sha)) continue
    shas.add(c.sha)
    const w = byId.get(c.workspaceId)
    entries.push({ key: `commit:${c.sha}`, at: c.at, kind: 'commit', tag: w?.worktreeTag || w?.repoName || '', text: c.subject })
  }
  return entries.sort((a, b) => b.at - a.at || a.key.localeCompare(b.key)).slice(0, TODAY_MAX)
}
