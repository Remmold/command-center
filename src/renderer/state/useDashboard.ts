import { useMemo } from 'react'
import { useChatItemsStore } from './chatItemsStore'
import { dashboard, type Dashboard, type ObservedTail } from './dashboard'
import { useObservedStore } from './observedStore'
import { useSessionSources } from './workSessions'
import { useAccounts } from './useAccounts'
import { useChatDrawerStore } from './chatDrawer'
import { useApprovalsStore } from './approvalsStore'
import { useSeenSessionsStore } from './seenSessionsStore'
import { useTestFlowsFolder } from './testFlowStore'
import { useWorkBoardStore } from './workBoardStore'
import { useRecentCommits } from './useRecentCommits'

function useObservedTail(): ObservedTail | null {
  const viewing = useObservedStore((s) => s.viewing)
  const items = useObservedStore((s) => s.items)
  return useMemo(() => (viewing ? { ...viewing, items } : null), [viewing, items])
}

export function useDashboard(now: number): Dashboard {
  const sources = useSessionSources()
  const chatItems = useChatItemsStore((s) => s.items)
  const observedTail = useObservedTail()
  const accounts = useAccounts()
  const drawerPaneId = useChatDrawerStore((s) => s.paneId)
  const streams = useWorkBoardStore((s) => s.view.streams)
  const approvals = useApprovalsStore((s) => s.byPane)
  const openedAt = useSeenSessionsStore((s) => s.openedAt)
  const testFlowsFolder = useTestFlowsFolder() ?? ''
  const changes = useWorkBoardStore((s) => s.view.changes)
  const hostedWorkspaces = useMemo(() => sources.hosted.map((h) => h.workspaceId), [sources.hosted])
  const commits = useRecentCommits(hostedWorkspaces)
  return useMemo(
    () =>
      dashboard({
        ...sources,
        chatItems,
        observedTail,
        now,
        accounts,
        drawerPaneId,
        streams,
        approvals,
        openedAt,
        testFlowsFolder,
        changes,
        commits
      }),
    [sources, chatItems, observedTail, now, accounts, drawerPaneId, streams, approvals, openedAt, testFlowsFolder, changes, commits]
  )
}
