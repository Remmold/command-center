import { describe, expect, it } from 'vitest'
import { dropClosed, stampOnScreen } from './seenSessions'

describe('stampOnScreen', () => {
  it('stamps the chat leaving and the chat coming on screen', () => {
    expect(stampOnScreen({ a: 1, b: 2 }, 'a', 'c', 50)).toEqual({ a: 50, b: 2, c: 50 })
  })

  it('stamps only one side when the other is off screen, and changes nothing with neither', () => {
    expect(stampOnScreen({}, null, 'a', 5)).toEqual({ a: 5 })
    expect(stampOnScreen({ a: 1 }, 'a', null, 9)).toEqual({ a: 9 })
    const same = { a: 1 }
    expect(stampOnScreen(same, null, null, 9)).toBe(same)
  })
})

describe('dropClosed', () => {
  it('forgets closed sessions and keeps the object when none of them were stamped', () => {
    expect(dropClosed({ a: 1, b: 2 }, ['a'])).toEqual({ b: 2 })
    const same = { a: 1 }
    expect(dropClosed(same, ['z'])).toBe(same)
  })
})
