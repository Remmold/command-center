import { writeActionBlock, type ActionBlockKind } from './actionBlocks'
import { WORK_STATUS_INSTRUCTIONS } from './workStatus'

export const FRESH_SESSION_TAG = 'fresh-session'

export interface FreshSessionBlock {
  /** Why a clean start helps, one line. */
  reason: string
  /** Sent verbatim as the first message of the new session; it may span lines and hold fenced code. */
  message: string
}

const PARTS: ActionBlockKind<keyof FreshSessionBlock>['parts'] = [
  { label: 'reason', oneLine: true },
  { label: 'message', oneLine: false }
]

export const writeFreshSession = (block: FreshSessionBlock): string => writeActionBlock({ tag: FRESH_SESSION_TAG, parts: PARTS, instructions: [] }, block)

export const freshSessionOf = (fields: Record<string, string>): FreshSessionBlock => ({ reason: fields.reason, message: fields.message })

const EXAMPLE = writeFreshSession({
  reason: '<one line: why a clean session helps, e.g. this conversation is long and the next step stands alone>',
  message: '<the first message of the new session, written so it needs nothing from this conversation>'
})

const INSTRUCTIONS = [
  'Starting a fresh session: when this conversation has grown long (about 150k tokens) and the next step can start clean, or when the user asks for a new session, write one fresh-session block (the fence is four backticks so the message may hold fenced code):',
  EXAMPLE,
  'Rules for a fresh session:',
  "- The new session sees none of this conversation. Everything it needs must be in a file it can read, or in the message: if the plan is only in this conversation and you can write files, save it to a file first, then name that file in the message.",
  '- The message is short and starts the work, e.g. "start phase 1 of the rebuild in .design/plan.md"; name the files to read first and the decisions already made.',
  '- Offer it at most once per conversation unless the user declines and asks again; a message from the user after the card makes it read-only.',
  '- After the block, tell the user to press Accept on the card: the app then starts a new session in this same chat and sends the message as the first prompt. Never claim the new session has started.'
]

/** The fresh-session kind; an older card reads Superseded, since pressing it clears the conversation it sits in. */
export const FRESH_SESSION_BLOCK: ActionBlockKind<keyof FreshSessionBlock> = { tag: FRESH_SESSION_TAG, parts: PARTS, instructions: INSTRUCTIONS }

/** Every kind an ordinary session may write; only the main chat writes the rest (`ACTION_BLOCKS`). */
export const SESSION_ACTION_BLOCKS: readonly ActionBlockKind[] = [FRESH_SESSION_BLOCK]

/** Appended to an ordinary session's system prompt, so a resumed session has it too. */
export const SESSION_INSTRUCTIONS = [
  'The app you run in, Command Center, reads certain fenced blocks in your replies: a fresh-session block becomes a card the user can press, and the app performs the action only on that click; a work-status block becomes a status note.',
  'A block of any other kind is shown as plain text. Write blocks only of the kinds below, in exactly the form shown.',
  '',
  ...INSTRUCTIONS,
  '',
  ...WORK_STATUS_INSTRUCTIONS
].join('\n')
