import { create } from 'zustand'
import { startStep, type PickerStep } from './projectPicker'
import { focusedTarget } from './sessionNavigation'
import { useWorkspacesStore } from './workspacesStore'

interface LauncherState {
  /** The step the project picker opened at; null while it is closed. */
  opened: PickerStep | null
  /** Bumped on every open, so reopening at the same step starts afresh. */
  openCount: number
  /** Text the new session's message box starts with; set only by Start a session with this. */
  draft: string | null
  open: (step: PickerStep, draft?: string) => void
  close: () => void
}

export const useLauncherStore = create<LauncherState>((set) => ({
  opened: null,
  openCount: 0,
  draft: null,
  open: (step, draft) => set((s) => ({ opened: step, openCount: s.openCount + 1, draft: draft ?? null })),
  close: () => set({ opened: null, draft: null })
}))

/** Start a session with this: the project list; the picked workspace's new session has `text` in its message box, unsent. */
export function pickProjectWithDraft(text: string): void {
  useLauncherStore.getState().open({ kind: 'projects' }, text)
}

/** + New session and Ctrl+T: the project list. */
export function pickProject(): void {
  useLauncherStore.getState().open({ kind: 'projects' })
}

/** Past sessions… and Ctrl+L: the sessions of the given project, else of the focused chat's, else the project list. */
export function pickPastSession(workspaceId: string | null = focusedTarget()?.workspaceId ?? null): void {
  useLauncherStore.getState().open(startStep(workspaceId, useWorkspacesStore.getState().workspaces))
}
