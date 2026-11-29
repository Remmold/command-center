import type { SessionGroup, HostedRow } from './sessionList'

/** A session offered in Send to sessions…, and whether it starts ticked. */
export interface BroadcastTarget {
  row: HostedRow
  ticked: boolean
}

/**
 * The hosted sessions a prompt can go to at once, in the Work list's order: those with a process that has had a turn.
 * Running and Your turn start ticked; one waiting on an approval is offered unticked, as the prompt would wait behind it.
 */
export function broadcastTargets(groups: readonly SessionGroup[]): BroadcastTarget[] {
  return groups
    .flatMap((g) => g.rows)
    .filter((r): r is HostedRow => r.kind === 'hosted' && r.status !== 'idle')
    .map((row) => ({ row, ticked: row.status !== 'needs-approval' }))
}

/** The note after a send: "Sent to 3 sessions", naming any the prompt did not reach. */
export function broadcastResult(sent: readonly { title: string; reached: boolean }[]): string {
  const reached = sent.filter((s) => s.reached).length
  const missed = sent.filter((s) => !s.reached).map((s) => s.title)
  const head = `Sent to ${reached} ${reached === 1 ? 'session' : 'sessions'}`
  return missed.length > 0 ? `${head}; did not reach ${missed.join(', ')}` : head
}
