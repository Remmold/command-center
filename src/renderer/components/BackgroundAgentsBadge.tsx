import { Bot } from 'lucide-react'
import type { SessionStatus } from '../../shared/types'
import { backgroundAgents, backgroundAgentsTooltip } from '../state/backgroundAgents'
import { useSubagentTasksStore } from '../state/subagentTasksStore'
import { Badge } from './ui/Badge'

/** On a Your turn session's row: how many of its agents still work after the turn, so the row does not read as done. */
export function BackgroundAgentsBadge({ paneId, status }: { paneId: string; status: SessionStatus }) {
  const tasks = useSubagentTasksStore((s) => s.byPane[paneId])
  const agents = backgroundAgents(tasks, status)
  if (agents.length === 0) return null
  const tooltip = backgroundAgentsTooltip(agents)
  return (
    <Badge tone="muted" tooltip={tooltip} label={tooltip.split('\n')[0]}>
      <Bot size={10} strokeWidth={2} className="-mt-px mr-0.5 inline" aria-hidden />
      {agents.length}
    </Badge>
  )
}
