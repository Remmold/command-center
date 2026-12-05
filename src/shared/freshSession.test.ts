import { describe, expect, it } from 'vitest'
import { actionSegments, actionStates } from './actionBlocks'
import type { ChatItem } from './chatItems'
import { FRESH_SESSION_TAG, SESSION_ACTION_BLOCKS, SESSION_INSTRUCTIONS, freshSessionOf, writeFreshSession } from './freshSession'

const reply = (id: string, text: string): ChatItem => ({ kind: 'assistant', id, content: [{ type: 'text', text }] }) as ChatItem
const user = (id: string): ChatItem => ({ kind: 'user', id, text: 'ok' }) as ChatItem

describe('fresh-session block', () => {
  const block = { reason: 'The conversation is long.', message: 'start phase 1 of the rebuild in .design/plan.md\n\n```ts\nconst a = 1\n```' }

  it('round-trips a message that holds fenced code', () => {
    const [segment] = actionSegments(writeFreshSession(block), SESSION_ACTION_BLOCKS)
    expect(segment).toMatchObject({ kind: 'block', tag: FRESH_SESSION_TAG })
    expect(segment.kind === 'block' && freshSessionOf(segment.fields)).toEqual(block)
  })

  it('does not parse a block without a message', () => {
    const raw = '````fresh-session\nreason: because\n````'
    expect(actionSegments(raw, SESSION_ACTION_BLOCKS)[0].kind).toBe('invalid')
  })

  it('reaches an ordinary session through its appended instructions', () => {
    for (const kind of SESSION_ACTION_BLOCKS) for (const line of kind.instructions) expect(SESSION_INSTRUCTIONS).toContain(line)
  })
})

describe('fresh-session card state', () => {
  const text = `Ready.\n${writeFreshSession({ reason: 'long', message: 'go' })}`
  const states = (items: ChatItem[], settled: boolean) => [...actionStates(items, settled, SESSION_ACTION_BLOCKS, { featureNames: [] }).values()]

  it('is live only once the reply has settled', () => {
    expect(states([reply('a', text)], false)).toEqual(['waiting'])
    expect(states([reply('a', text)], true)).toEqual(['live'])
  })

  it('goes read-only after any later user message', () => {
    expect(states([reply('a', text), user('u')], true)).toEqual(['superseded'])
  })

  it('leaves only the newest card live', () => {
    expect(states([reply('a', text), reply('b', text)], true)).toEqual(['superseded', 'live'])
  })
})
