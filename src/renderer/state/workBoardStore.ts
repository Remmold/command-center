import { create } from 'zustand'
import type { WorkBoardView } from '../../shared/workBoard'

interface WorkBoardState {
  view: WorkBoardView
  initialized: boolean
  init: () => void
}

/** The work streams main keeps from the sessions' work-status blocks. */
export const useWorkBoardStore = create<WorkBoardState>((set, get) => ({
  view: { streams: [], changes: [] },
  initialized: false,
  init: () => {
    if (get().initialized) return
    set({ initialized: true })
    let changed = false
    window.api.workBoard.onChanged((view) => {
      changed = true
      set({ view })
    })
    window.api.workBoard
      .list()
      .then((view) => {
        if (!changed) set({ view })
      })
      .catch((err) => console.error('failed to load the work board', err))
  }
}))
