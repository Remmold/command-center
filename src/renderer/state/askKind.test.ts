import { describe, expect, it } from 'vitest'
import { guessAskKind } from './askKind'

describe('guessAskKind', () => {
  it.each([
    ['Approve the spec in .scratch/feature/spec.md', 'approve'],
    ['Review the plan and OK it', 'approve'],
    ['Review and merge PR #1331', 'review'],
    ['Retest the incident card on port 4175, steps 1-3', 'test'],
    ['Try the new Dashboard and check the Today feed', 'test'],
    ['Tell Jozelle #1331 is ready for testing', 'tell'],
    ['Send the PR link to Anna', 'tell'],
    ['Decide between the drawer and a dialog', 'decide'],
    ['Pick A or B', 'decide'],
    ['Restart pnpm dev', 'run'],
    ['Run pnpm install, then test the login', 'run']
  ] as const)('%s → %s', (text, kind) => {
    expect(guessAskKind(text)).toBe(kind)
  })

  it('takes the earliest keyword, so a step that tests and then tells is test', () => {
    expect(guessAskKind('Test the build, then tell Jozelle')).toBe('test')
    expect(guessAskKind('Tell Jozelle once you tested the build')).toBe('tell')
  })

  it('falls back to reply with no keyword, and ignores keywords inside other words', () => {
    expect(guessAskKind('Answer the question about the colour')).toBe('reply')
    expect(guessAskKind('Look over the contest results')).toBe('reply')
  })
})
