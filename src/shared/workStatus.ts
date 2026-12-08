import { closesFence } from './actionBlocks'

export const WORK_STATUS_TAG = 'work-status'

export const STREAM_STATES = ['building', 'fixing', 'measuring', 'reviewing', 'waiting for you', 'blocked', 'done'] as const

export const ASK_KINDS = ['test', 'tell', 'approve', 'decide', 'run', 'review', 'reply'] as const
export type AskKind = (typeof ASK_KINDS)[number]

export interface WorkAsk {
  kind: AskKind
  text: string
}

/** One stream's full current state as a session wrote it; an optional field left out or empty is absent. */
export interface WorkStatusBlock {
  stream: string
  where?: string
  /** One of `STREAM_STATES` when the session kept to the list; any other state is kept as written. */
  state?: string
  now?: string
  next?: string
  waiting?: string
  asks: WorkAsk[]
}

const FIELDS = ['stream', 'where', 'state', 'now', 'next', 'waiting'] as const
type Field = (typeof FIELDS)[number]

export type WorkStatusSegment = { kind: 'text'; text: string } | { kind: 'block'; block: WorkStatusBlock }

const isAskKind = (word: string): word is AskKind => (ASK_KINDS as readonly string[]).includes(word)

function parseAsk(value: string): WorkAsk | null {
  const bar = value.indexOf('|')
  const word = bar < 0 ? '' : value.slice(0, bar).trim().toLowerCase()
  const text = (bar < 0 ? value : value.slice(bar + 1)).trim()
  if (text === '') return null
  return { kind: isAskKind(word) ? word : 'reply', text }
}

/** The block a fence's body holds, or null without a stream name; lines that are not `label: value` are ignored. */
function parseBody(lines: readonly string[]): WorkStatusBlock | null {
  const fields: Partial<Record<Field, string>> = {}
  const asks: WorkAsk[] = []
  for (const line of lines) {
    const match = /^\s*([a-z]+):[ \t]*(.*)$/i.exec(line)
    if (!match) continue
    const label = match[1].toLowerCase()
    const value = match[2].trim()
    if (label === 'ask') {
      const ask = parseAsk(value)
      if (ask && !asks.some((a) => a.kind === ask.kind && a.text === ask.text)) asks.push(ask)
    } else if ((FIELDS as readonly string[]).includes(label) && value !== '') fields[label as Field] = value
  }
  if (!fields.stream) return null
  return { ...fields, stream: fields.stream, asks }
}

/** True when the text may hold a work-status block; a cheap test before splitting. */
export const mentionsWorkStatus = (text: string): boolean => text.includes(WORK_STATUS_TAG)

/**
 * A reply's text split into ordinary text and work-status blocks, in order. A block with no closing fence yet (still
 * streaming) or without a stream name stays text.
 */
export function workStatusSegments(text: string): WorkStatusSegment[] {
  if (!mentionsWorkStatus(text)) return [{ kind: 'text', text }]
  const open = new RegExp('^(`{3,})' + WORK_STATUS_TAG + '[ \\t]*$')
  const lines = text.split(/\r?\n/)
  const segments: WorkStatusSegment[] = []
  let plain: string[] = []
  const flush = (): void => {
    if (plain.join('').trim() !== '') segments.push({ kind: 'text', text: plain.join('\n') })
    plain = []
  }
  for (let i = 0; i < lines.length; i++) {
    const opened = open.exec(lines[i])
    const end = opened ? lines.findIndex((l, j) => j > i && closesFence(l, opened[1].length)) : -1
    const block = end < 0 ? null : parseBody(lines.slice(i + 1, end))
    if (!block) {
      plain.push(lines[i])
      continue
    }
    flush()
    segments.push({ kind: 'block', block })
    i = end
  }
  flush()
  return segments
}

/** Every work-status block in a reply, in order. */
export const parseWorkStatus = (text: string): WorkStatusBlock[] =>
  workStatusSegments(text).flatMap((s) => (s.kind === 'block' ? [s.block] : []))

/** The block as a session writes it: four backticks, fields in order, an absent field left out, one line per ask. */
export function writeWorkStatus(block: WorkStatusBlock): string {
  const oneLine = (value: string): string => value.replace(/\s*\r?\n\s*/g, ' ').trim()
  const fields = FIELDS.flatMap((f) => (block[f] ? [`${f}: ${oneLine(block[f] ?? '')}`] : []))
  const asks = block.asks.map((a) => `ask: ${a.kind} | ${oneLine(a.text)}`)
  return ['````' + WORK_STATUS_TAG, ...fields, ...asks, '````'].join('\n')
}

const EXAMPLE = [
  '````' + WORK_STATUS_TAG,
  'stream: <exact stream name, e.g. #1331 incident card>',
  'where: <PR, branch or worktree, local URL or port>',
  `state: <${STREAM_STATES.join(' | ')}>`,
  'now: <one line: what is happening now>',
  'next: <one line: what comes after>',
  'waiting: <who it waits on: me, a reviewer, a name; empty when nobody>',
  'ask: <kind> | <one thing only the user can do>',
  '````'
].join('\n')

export const WORK_STATUS_INSTRUCTIONS: readonly string[] = [
  "Work status: at the end of a turn, write one work-status block per work stream whose state, now, next or waiting changed, or when an ask for the user appeared or cleared. Write none when nothing changed. The app files it on the user's dashboard and shows it as a status note, not a card:",
  EXAMPLE,
  'Rules for work status:',
  "- A block is the stream's full current state: an ask left out is cleared, so repeat every ask still open.",
  '- Any session may update any stream by its exact name; a new name starts a new stream.',
  '- Keep now and next to one line each. Write state done once the work is finished.',
  '- Ask kinds: test (try something in a running app), tell (tell or send something to a person), approve (a spec, plan, PR text or wording), decide (pick between options), run (restart, start, install, deploy), review (a PR or merge), reply (anything else).',
  '- An ask is only something the user must do themselves, never your own next step; one ask line each.'
]

/** The chat's one-line chip for a block: "Status updated: <stream> · <state> · 2 asks". */
export function workStatusLabel(block: WorkStatusBlock): string {
  const asks = block.asks.length === 0 ? [] : [`${block.asks.length} ask${block.asks.length === 1 ? '' : 's'}`]
  return [`Status updated: ${block.stream}`, ...(block.state ? [block.state] : []), ...asks].join(' · ')
}
