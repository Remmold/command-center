import { useFreshStartStore } from './freshStartStore'

/**
 * Restarts a mounted chat on a new Claude session and sends `message` as its first prompt. The chat itself stops, clears and
 * relaunches; a failed start keeps the old conversation.
 */
export function startFreshSession(paneId: string, message: string): void {
  useFreshStartStore.getState().request(paneId, { prepare: async () => message })
}
