import { MAIN_CHAT_PANE_ID } from '../../shared/mainChat'
import { useFreshStartStore } from './freshStartStore'
import { resetMainChat } from './mainChatStore'

/**
 * Restarts a mounted chat on a new Claude session and sends `message` as its first prompt. The chat itself stops, clears and
 * relaunches (ADR 0004); a failed start keeps the old conversation. The main chat goes through its own reset, so its new
 * session still opens with the digest and its role.
 */
export function startFreshSession(paneId: string, message: string): void {
  if (paneId === MAIN_CHAT_PANE_ID) void resetMainChat(undefined, message)
  else useFreshStartStore.getState().request(paneId, { prepare: async () => message })
}
