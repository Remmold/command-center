import type { SubagentTask, SubagentTasks } from '../components/chat/subagents'
import type { SessionStatus } from '../../shared/types'

/**
 * Agents still working after a Your turn session's turn ended: the turn looks finished, but these will report back.
 * Mid-turn the working line already says so, so a Running or Needs approval session has none here.
 */
export function backgroundAgents(tasks: SubagentTasks | undefined, status: SessionStatus): SubagentTask[] {
  if (status !== 'your-turn' || !tasks) return []
  return Object.values(tasks)
    .filter((t) => t.status === 'working')
    .sort((a, b) => a.startTime - b.startTime)
}

/** The badge's hover text: one line per agent, oldest first. */
export function backgroundAgentsTooltip(agents: readonly SubagentTask[]): string {
  const head = agents.length === 1 ? '1 agent still working' : `${agents.length} agents still working`
  return [head, ...agents.map((a) => `· ${a.description}`)].join('\n')
}
