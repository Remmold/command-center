import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Workspace } from '../../shared/types'
import { useProjectViewsStore } from './projectViewsStore'
import { useWorkspacesStore } from './workspacesStore'

const makeWorkspace = (overrides: Partial<Workspace> = {}): Workspace => ({
  id: 'w1',
  name: 'demo',
  path: 'C:/work/demo',
  createdAt: 0,
  profileId: 'default',
  repoGroupKey: 'key-demo',
  repoName: 'demo',
  worktreeTag: '',
  ...overrides
})

describe('session provider defaults and persistence', () => {
  beforeEach(() => {
    vi.stubGlobal('window', {
      api: {
        claude: { stop: vi.fn() },
        chatHistory: { loadSync: () => ({}), apply: vi.fn() }
      }
    })
    useProjectViewsStore.setState({ views: {}, order: [], activeProjectId: null })
    useWorkspacesStore.setState({ workspaces: [], loading: false, loaded: true })
  })

  it('uses the workspace default provider (unset means Claude), lets the other be picked without changing the default, and keeps each session provider when the default changes', () => {
    const wClaude = makeWorkspace()
    useWorkspacesStore.setState({ workspaces: [wClaude] })
    useProjectViewsStore.getState().openProject(wClaude)

    const first = useProjectViewsStore.getState().views.w1.claudeSessions[0]
    expect(first.provider).toBeUndefined()

    // Pick the other provider (Google) without changing the workspace's default.
    const pickedGoogle = useProjectViewsStore.getState().addClaudeSession('w1', { provider: 'google' })
    expect(pickedGoogle?.provider).toBe('google')
    expect(useWorkspacesStore.getState().workspaces[0].defaultProvider).toBeUndefined()

    // Change workspace default to Google; existing Claude session keeps its provider, new default session uses Google.
    const wGoogle = makeWorkspace({ defaultProvider: 'google' })
    useWorkspacesStore.setState({ workspaces: [wGoogle] })
    const defaultGoogle = useProjectViewsStore.getState().addClaudeSession('w1')
    expect(defaultGoogle?.provider).toBe('google')

    // Change workspace default back to Claude; existing Google sessions keep Google.
    useWorkspacesStore.setState({ workspaces: [makeWorkspace({ defaultProvider: undefined })] })
    const sessions = useProjectViewsStore.getState().views.w1.claudeSessions
    expect(sessions.find((s) => s.id === first.id)?.provider).toBeUndefined()
    expect(sessions.find((s) => s.id === pickedGoogle!.id)?.provider).toBe('google')
    expect(sessions.find((s) => s.id === defaultGoogle!.id)?.provider).toBe('google')
  })
})
