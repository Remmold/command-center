import { describe, expect, it } from 'vitest'
import { MAX_QUICK_REPLIES, parseQuickReplies } from './quickReplies'

describe('parseQuickReplies', () => {
  it('keeps one reply per line, trimmed, in order, commas and all', () => {
    expect(parseQuickReplies(' continue \r\nkeep going, ping me when done\n')).toEqual(['continue', 'keep going, ping me when done'])
  })

  it('drops blank lines and repeats', () => {
    expect(parseQuickReplies('yes\n\n  \nyes\nstatus?')).toEqual(['yes', 'status?'])
  })

  it('keeps at most eight', () => {
    const many = Array.from({ length: 12 }, (_, i) => `reply ${i}`).join('\n')
    expect(parseQuickReplies(many)).toHaveLength(MAX_QUICK_REPLIES)
  })
})
