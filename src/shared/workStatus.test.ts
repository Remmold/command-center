import { describe, expect, it } from 'vitest'
import { SESSION_INSTRUCTIONS } from './freshSession'
import { WORK_STATUS_INSTRUCTIONS, parseWorkStatus, workStatusLabel, workStatusSegments, writeWorkStatus, type WorkStatusBlock } from './workStatus'

const full: WorkStatusBlock = {
  stream: '#1331 incident card',
  where: 'PR #1331 · continuum-incidentdate · http://localhost:4175',
  state: 'fixing',
  now: 'Jozelle round 2: card date empty with Idag, thank-you page fix',
  next: 'Spinnrock cases, then your test on the test slot',
  waiting: 'me',
  asks: [
    { kind: 'test', text: 'Retest the incident card on port 4175, steps 1-3' },
    { kind: 'tell', text: 'Tell Jozelle #1331 is ready for testing' }
  ]
}

const block = (...lines: string[]): string => ['````work-status', ...lines, '````'].join('\n')

describe('work-status block', () => {
  it('parses a single block with every field', () => {
    expect(parseWorkStatus(writeWorkStatus(full))).toEqual([full])
  })

  it('returns several blocks in order', () => {
    const text = `${block('stream: one', 'state: building')}\n\n${block('stream: two', 'state: done')}`
    expect(parseWorkStatus(text).map((b) => [b.stream, b.state])).toEqual([
      ['one', 'building'],
      ['two', 'done']
    ])
  })

  it('keeps every ask line, dropping an exact repeat', () => {
    const text = block('stream: s', 'ask: test | one', 'ask: approve | two', 'ask: test | one', 'ask: test | three')
    expect(parseWorkStatus(text)[0].asks).toEqual([
      { kind: 'test', text: 'one' },
      { kind: 'approve', text: 'two' },
      { kind: 'test', text: 'three' }
    ])
  })

  it('leaves out missing and empty optional fields', () => {
    expect(parseWorkStatus(block('stream: s', 'waiting:'))).toEqual([{ stream: 's', asks: [] }])
  })

  it('reads an unknown ask kind, or an ask with no kind, as reply', () => {
    const text = block('stream: s', 'ask: dance | Do the thing', 'ask: Just answer me', 'ask: test |')
    expect(parseWorkStatus(text)[0].asks).toEqual([
      { kind: 'reply', text: 'Do the thing' },
      { kind: 'reply', text: 'Just answer me' }
    ])
  })

  it('keeps an unknown state as written', () => {
    expect(parseWorkStatus(block('stream: s', 'state: polishing'))[0].state).toBe('polishing')
  })

  it('splits a block out of the text around it', () => {
    const text = `Done with the fix.\n\n${block('stream: s', 'state: done')}\n\nAnything else?`
    expect(workStatusSegments(text)).toEqual([
      { kind: 'text', text: 'Done with the fix.\n' },
      { kind: 'block', block: { stream: 's', state: 'done', asks: [] } },
      { kind: 'text', text: '\nAnything else?' }
    ])
  })

  it('leaves a block without a stream, or one still streaming, as text', () => {
    const noStream = block('state: done', 'now: x')
    expect(workStatusSegments(noStream)).toEqual([{ kind: 'text', text: noStream }])
    const open = '````work-status\nstream: s\nstate: fixing'
    expect(workStatusSegments(open)).toEqual([{ kind: 'text', text: open }])
    expect(parseWorkStatus('````work-status\n\u0000:::\n````')).toEqual([])
  })

  it('reads CRLF text', () => {
    expect(parseWorkStatus(writeWorkStatus(full).replace(/\n/g, '\r\n'))).toEqual([full])
  })

  it('writes a multi-line value on one line', () => {
    expect(parseWorkStatus(writeWorkStatus({ stream: 's', now: 'one\ntwo', asks: [] }))[0].now).toBe('one two')
  })

  it('reaches an ordinary session through its appended instructions', () => {
    for (const line of WORK_STATUS_INSTRUCTIONS) expect(SESSION_INSTRUCTIONS).toContain(line)
  })

  it('labels the chat chip with the stream, state and ask count', () => {
    expect(workStatusLabel(full)).toBe('Status updated: #1331 incident card · fixing · 2 asks')
    expect(workStatusLabel({ stream: 's', asks: [{ kind: 'run', text: 'x' }] })).toBe('Status updated: s · 1 ask')
  })
})
