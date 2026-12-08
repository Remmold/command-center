import { create } from 'zustand'
import { createJSONStorage, persist } from 'zustand/middleware'
import { hostedIds, useChatDrawerStore } from './chatDrawer'
import { useChatPairStore } from './chatPairStore'
import { useProjectViewsStore } from './projectViewsStore'
import { dropClosed, stampOnScreen, type OpenedAt } from './seenSessions'
import { paneOnScreen } from './sessionNavigation'
import { useViewStore } from './viewStore'

interface SeenSessionsState {
  openedAt: OpenedAt
}

/** When each session's chat was last on screen, in Work or the chat drawer; Your turn dims asks older than that. */
export const useSeenSessionsStore = create<SeenSessionsState>()(
  persist(() => ({ openedAt: {} as OpenedAt }), {
    name: 'command-center.seen-sessions',
    storage: createJSONStorage(() => localStorage),
    version: 1
  })
)

let initialised = false

export function initSeenSessions(): void {
  if (initialised) return
  initialised = true
  let onScreen = paneOnScreen()
  const follow = (): void => {
    const next = paneOnScreen()
    if (next === onScreen) return
    useSeenSessionsStore.setState((s) => ({ openedAt: stampOnScreen(s.openedAt, onScreen, next, Date.now()) }))
    onScreen = next
  }
  useViewStore.subscribe(follow)
  useChatDrawerStore.subscribe(follow)
  useChatPairStore.subscribe(follow)
  useProjectViewsStore.subscribe((s, prev) => {
    if (s.views !== prev.views) {
      const open = new Set(hostedIds(s.views))
      const closed = hostedIds(prev.views).filter((id) => !open.has(id))
      useSeenSessionsStore.setState((st) => ({ openedAt: dropClosed(st.openedAt, closed) }))
    }
    follow()
  })
}
