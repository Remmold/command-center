import { useMemo } from 'react'
import type { ActionState } from '../../../shared/actionBlocks'
import { FRESH_SESSION_TAG, freshSessionOf } from '../../../shared/freshSession'
import { ActionCardShell, CardField } from './ActionCardShell'
import { useToolContext } from './toolContext'

/** A clean start the chat offers: Accept restarts this chat on a new Claude session and sends the message as its first prompt. */
export function FreshSessionCard({ cardKey, fields, state }: { cardKey: string; fields: Record<string, string>; state: ActionState }) {
  const { session } = useToolContext()
  const block = useMemo(() => freshSessionOf(fields), [fields])
  return (
    <ActionCardShell
      tag={FRESH_SESSION_TAG}
      title="Fresh session"
      subject={block.reason}
      state={state}
      doneNote="Started"
      preflight={session ? async () => null : null}
      preflightKey=""
      button="Accept"
      running="Starting…"
      run={async () => session?.freshSession.accept(cardKey, block)}
      failed="The fresh session did not start"
    >
      <CardField label="Why">{block.reason}</CardField>
      <CardField label="First message" verbatim markdown>
        {block.message}
      </CardField>
    </ActionCardShell>
  )
}
