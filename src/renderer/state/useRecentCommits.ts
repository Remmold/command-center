import { useEffect, useMemo, useState } from 'react'
import type { RecentCommit } from '../../shared/workBoard'

const REFRESH_MS = 60_000
/** Alt-tabbing back and forth should not run git each time. */
const FOCUS_GAP_MS = 15_000
const NONE: RecentCommit[] = []

/** The last 6 hours' commits in these workspaces, read once a minute and when the window gets focus. */
export function useRecentCommits(workspaceIds: readonly string[]): RecentCommit[] {
  const key = useMemo(() => [...new Set(workspaceIds)].sort().join('\n'), [workspaceIds])
  const [commits, setCommits] = useState<RecentCommit[]>(NONE)

  useEffect(() => {
    const ids = key ? key.split('\n') : []
    if (ids.length === 0) {
      setCommits(NONE)
      return
    }
    let active = true
    let lastAt = 0
    const refresh = (): void => {
      lastAt = Date.now()
      window.api.workBoard
        .commits(ids)
        .then((found) => active && setCommits(found))
        .catch((err) => console.error('could not read recent commits', err))
    }
    const onFocus = (): void => {
      if (Date.now() - lastAt >= FOCUS_GAP_MS) refresh()
    }
    refresh()
    const timer = setInterval(refresh, REFRESH_MS)
    window.addEventListener('focus', onFocus)
    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [key])

  return commits
}
