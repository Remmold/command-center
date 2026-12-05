import { useMemo } from 'react'
import { actionStates } from '../../../shared/actionBlocks'
import { SESSION_ACTION_BLOCKS } from '../../../shared/freshSession'
import { startFreshSession } from '../../state/freshSession'
import type { ChatItem } from './types'
import type { SessionHost } from './toolContext'

/** What draws a hosted chat's action blocks as cards; undefined for a transcript with no pane, which shows them as text. */
export function useActionHost(items: ChatItem[], busy: boolean, paneId: string | undefined): SessionHost | undefined {
  return useMemo(() => {
    if (paneId === undefined) return undefined
    const states = actionStates(items, !busy, SESSION_ACTION_BLOCKS, { featureNames: [] })
    return {
      kinds: SESSION_ACTION_BLOCKS,
      states,
      freshSession: {
        // Only a live card acts: the click on it is the one consent, and a card gone read-only meanwhile does nothing.
        accept: async (key, block) => {
          if (states.get(key) !== 'live') return undefined
          startFreshSession(paneId, block.message)
          return null
        }
      }
    }
  }, [items, busy, paneId])
}
