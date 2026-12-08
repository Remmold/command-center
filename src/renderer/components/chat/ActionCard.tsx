import { ACTION_NOT_UNDERSTOOD, actionKey, actionSegments, type ActionBlockKind } from '../../../shared/actionBlocks'
import { Markdown } from '../ui/Markdown'
import { FreshSessionCard } from './FreshSessionCard'
import { WorkStatusText } from './WorkStatusChip'
import { useToolContext } from './toolContext'

/** A reply's text with each action block of `kinds` drawn as a card; a block that did not parse stays text, with a note. */
export function ActionBlocksText({ text, itemId, block, kinds }: { text: string; itemId: string; block: number; kinds: readonly ActionBlockKind[] }) {
  const { session } = useToolContext()
  return (
    <>
      {actionSegments(text, kinds).map((segment, s) => {
        if (segment.kind === 'text') return <WorkStatusText key={s} text={segment.text} />
        if (segment.kind === 'invalid') {
          return (
            <div key={s}>
              <Markdown text={segment.raw} />
              <p data-action-note="" className="text-xs text-muted">
                {ACTION_NOT_UNDERSTOOD}
              </p>
            </div>
          )
        }
        const cardKey = actionKey(itemId, block, s)
        return <FreshSessionCard key={s} cardKey={cardKey} fields={segment.fields} state={session?.states.get(cardKey) ?? 'superseded'} />
      })}
    </>
  )
}
