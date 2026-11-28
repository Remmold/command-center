import { memo } from 'react'
import { useGeneralSettingsStore } from '../../state/generalSettingsStore'
import { Chip, ChipRow } from '../ui/ChipRow'
import { MessageColumn } from './MessageColumn'

/** One click sends a prompt from Settings → General → Quick replies; mid-turn it queues like a typed one. */
export const QuickReplies = memo(function QuickReplies({ onSend }: { onSend: (text: string) => void }) {
  const replies = useGeneralSettingsStore((s) => s.quickReplies)
  if (replies.length === 0) return null
  return (
    <div className="shrink-0 bg-editor px-5 pt-1">
      <MessageColumn>
        <ChipRow label="Quick replies">
          {replies.map((reply) => (
            <Chip key={reply} tooltip={`Send “${reply}”`} onClick={() => onSend(reply)}>
              {reply}
            </Chip>
          ))}
        </ChipRow>
      </MessageColumn>
    </div>
  )
})
