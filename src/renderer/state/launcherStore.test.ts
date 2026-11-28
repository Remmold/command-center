import { beforeEach, describe, expect, it } from 'vitest'
import { pickProject, pickProjectWithDraft, useLauncherStore } from './launcherStore'

describe('the launcher draft', () => {
  beforeEach(() => useLauncherStore.getState().close())

  it('opens the project list carrying the text for the new session', () => {
    pickProjectWithDraft('/flow build the thing')
    expect(useLauncherStore.getState()).toMatchObject({ opened: { kind: 'projects' }, draft: '/flow build the thing' })
  })

  it('is gone after closing, and a plain New session carries none', () => {
    pickProjectWithDraft('text')
    useLauncherStore.getState().close()
    expect(useLauncherStore.getState().draft).toBeNull()
    pickProjectWithDraft('text')
    pickProject()
    expect(useLauncherStore.getState().draft).toBeNull()
  })
})
