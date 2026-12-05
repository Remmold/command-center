import { createContext, useContext } from 'react'
import type { ToolPairs } from './toolCall'
import type { ChatItem } from './types'
import type { SubagentTasks } from './subagents'
import type { BackgroundOutcome, ForegroundCalls } from './runInBackground'
import type { ActionBlockKind, ActionState } from '../../../shared/actionBlocks'
import type { FreshSessionBlock } from '../../../shared/freshSession'

/** A hosted or followed session whose transcripts folder holds its subagents' own files. */
export interface TranscriptSource {
  cwd: string
  sessionId: string
}

/** What an Agent call needs beyond its items: the pane's live tasks and the means to stop one or read its transcript. */
export interface AgentHost {
  tasks: SubagentTasks
  /** True while the chat's CLI process runs; a call with no result is then still working. */
  running: boolean
  /** Sends `stop_task`; resolves to an error message when the CLI refused. */
  stop?: (taskId: string) => Promise<string | null>
  /** Where the session's transcripts are, for each subagent's own file. */
  transcript?: TranscriptSource
  /** The chat whose Agents tab an Agent call opens. */
  chatKey?: string
}

/** What "Run in background" needs: the calls the CLI could still move, and the means to ask it. */
export interface BackgroundHost {
  foreground: ForegroundCalls
  /** The session refused a move before, so the line no longer shows. */
  refused: boolean
  move: (toolUseIds: readonly string[]) => Promise<BackgroundOutcome>
}

/** What a card's button resolves with: why the action failed, null when it ran, or undefined when it did not run. */
export type ActionRun = Promise<string | null | undefined>

/** How each card in a hosted chat's transcript stands, and what its cards do. */
export interface SessionHost {
  /** The block kinds this chat's replies are drawn with. */
  kinds: readonly ActionBlockKind[]
  states: ReadonlyMap<string, ActionState>
  freshSession: {
    /** Restarts this chat on a new Claude session and sends the block's message first; only a live card's click does. */
    accept: (key: string, block: FreshSessionBlock) => ActionRun
  }
}

interface ToolContextValue {
  pairs: ToolPairs
  cwd: string | undefined
  /** The TodoWrite call holding the current list; it opens, earlier lists stay folded. */
  latestTodoId?: string
  /** Each Agent or SendMessage call's subagent items. */
  subagentItems: ReadonlyMap<string, ChatItem[]>
  agents?: AgentHost
  /** Tool calls still waiting on their result while the turn runs. */
  running: ReadonlySet<string>
  background?: BackgroundHost
  session?: SessionHost
}

const NO_PAIRS: ToolPairs = { resultFor: new Map(), isPaired: () => false }

export const ToolContext = createContext<ToolContextValue>({ pairs: NO_PAIRS, cwd: undefined, subagentItems: new Map(), running: new Set() })

export function useToolContext(): ToolContextValue {
  return useContext(ToolContext)
}
