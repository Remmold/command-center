import { describe, expect, it } from 'vitest'
import type { SubagentTask } from '../components/chat/subagents'
import { backgroundAgents, backgroundAgentsTooltip } from './backgroundAgents'

const task = (taskId: string, status: SubagentTask['status'], startTime: number): SubagentTask => ({
  taskId,
  description: `agent ${taskId}`,
  status,
  startTime
})

const TASKS = { b: task('b', 'working', 20), done: task('done', 'finished', 5), a: task('a', 'working', 10) }

describe('backgroundAgents', () => {
  it('lists the working agents of a Your turn session, oldest first', () => {
    expect(backgroundAgents(TASKS, 'your-turn').map((t) => t.taskId)).toEqual(['a', 'b'])
  })

  it('is empty mid-turn, while idle, and without tasks', () => {
    expect(backgroundAgents(TASKS, 'running')).toEqual([])
    expect(backgroundAgents(TASKS, 'needs-approval')).toEqual([])
    expect(backgroundAgents(TASKS, 'idle')).toEqual([])
    expect(backgroundAgents(undefined, 'your-turn')).toEqual([])
  })
})

describe('backgroundAgentsTooltip', () => {
  it('counts the agents and names each', () => {
    expect(backgroundAgentsTooltip([task('a', 'working', 1)])).toBe('1 agent still working\n· agent a')
    expect(backgroundAgentsTooltip([task('a', 'working', 1), task('b', 'working', 2)])).toBe('2 agents still working\n· agent a\n· agent b')
  })
})
