import { useState } from 'react'
import { ChevronDown, ChevronRight } from 'lucide-react'
import { Markdown } from '../ui/Markdown'
import { workStatusLabel, workStatusSegments, type WorkStatusBlock } from '../../../shared/workStatus'

const FIELD_ROWS = ['where', 'state', 'now', 'next', 'waiting'] as const

/** A work-status block as one quiet line, opening to its fields; a status note, never a pressable card. */
export function WorkStatusChip({ block }: { block: WorkStatusBlock }) {
  const [open, setOpen] = useState(false)
  const Chevron = open ? ChevronDown : ChevronRight
  return (
    <div data-work-status="" className="my-1">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-1 rounded text-[13px] text-muted opacity-80 hover:opacity-100 aria-expanded:opacity-100 focus-visible:outline focus-visible:outline-1 focus-visible:outline-focus"
      >
        <span>{workStatusLabel(block)}</span>
        <Chevron size={12} />
      </button>
      {open && (
        <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[13px]">
          {FIELD_ROWS.flatMap((f) =>
            block[f]
              ? [
                  <dt key={`${f}-k`} className="text-muted">
                    {f}
                  </dt>,
                  <dd key={`${f}-v`}>{block[f]}</dd>
                ]
              : []
          )}
          {block.asks.map((a, i) => [
            <dt key={`ask-${i}-k`} className="text-muted">
              ask · {a.kind}
            </dt>,
            <dd key={`ask-${i}-v`}>{a.text}</dd>
          ])}
        </dl>
      )}
    </div>
  )
}

/** Reply text with each closed work-status block drawn as a chip. */
export function WorkStatusText({ text }: { text: string }) {
  const segments = workStatusSegments(text)
  if (segments.length === 1 && segments[0].kind === 'text') return <Markdown text={text} />
  return (
    <>
      {segments.map((segment, s) => (segment.kind === 'text' ? <Markdown key={s} text={segment.text} /> : <WorkStatusChip key={s} block={segment.block} />))}
    </>
  )
}
