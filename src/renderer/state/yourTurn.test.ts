import { describe, expect, it } from 'vitest'
import { stepsLine, yourTurnSteps } from './yourTurn'

describe('yourTurnSteps', () => {
  it('reads the numbered steps under the TL;DR heading, as plain text', () => {
    const reply = [
      'Fixed the race in the follow logic.',
      '',
      '### TL;DR — your turn',
      '',
      '1. Restart `pnpm dev`',
      '2. Open the **Board** and check [the drawer](http://x)',
      ''
    ].join('\n')
    expect(yourTurnSteps(reply)).toEqual(['Restart pnpm dev', 'Open the Board and check the drawer'])
  })

  it('joins a step wrapped onto indented lines, and stops at the next heading', () => {
    const reply = ['## TL;DR - your turn', '1. Run the test flow', '   from the HTML', '2. Say ship', '## Notes', '3. not a step'].join('\n')
    expect(yourTurnSteps(reply)).toEqual(['Run the test flow from the HTML', 'Say ship'])
  })

  it('takes the last TL;DR when a reply quotes an earlier one', () => {
    const reply = ['### TL;DR — your turn', '1. old', 'text', '### TL;DR — your turn', '1. new'].join('\n')
    expect(yourTurnSteps(reply)).toEqual(['new'])
  })

  it('accepts a bold line as the heading, any case and dash', () => {
    expect(yourTurnSteps('**TLDR – Your Turn**\n1) Play a round')).toEqual(['Play a round'])
  })

  it('keeps the steps after a step’s fenced command, and adds the command to its step', () => {
    const reply = ['### TL;DR — your turn', '', '1. Restart the server:', '', '```', 'pnpm dev', '```', '', '2. Open the Board'].join('\n')
    expect(yourTurnSteps(reply)).toEqual(['Restart the server: pnpm dev', 'Open the Board'])
  })

  it('ignores a TL;DR heading quoted inside a code block', () => {
    const reply = ['### TL;DR — your turn', '1. Real step', '', 'The template reads:', '', '```markdown', '### TL;DR — your turn', '', '1. <concrete action item>', '```'].join('\n')
    expect(yourTurnSteps(reply)).toEqual(['Real step'])
  })

  it('is empty without the heading, or with a heading and no numbered steps', () => {
    expect(yourTurnSteps('1. Restart the server')).toEqual([])
    expect(yourTurnSteps('### TL;DR — your turn\n\nNothing to do.')).toEqual([])
    expect(yourTurnSteps('### TL;DR\n1. A summary, not an action')).toEqual([])
  })
})

describe('stepsLine', () => {
  it('numbers the steps on one line', () => {
    expect(stepsLine(['Restart', 'Open the Board'])).toBe('Your turn: 1. Restart · 2. Open the Board')
  })
})
