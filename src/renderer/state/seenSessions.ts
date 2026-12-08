/** When each hosted session's chat was last on screen, by pane id. */
export type OpenedAt = Readonly<Record<string, number>>

/**
 * Stamps both the chat leaving the screen and the one coming on with `now`: a chat counts as seen up to the moment it
 * was last looked at, so an ask that appeared while it was on screen is seen too.
 */
export function stampOnScreen(openedAt: OpenedAt, leaving: string | null, coming: string | null, now: number): OpenedAt {
  if (leaving === null && coming === null) return openedAt
  const next = { ...openedAt }
  if (leaving !== null) next[leaving] = now
  if (coming !== null) next[coming] = now
  return next
}

/** Without the sessions that closed; the same object when none did. */
export function dropClosed(openedAt: OpenedAt, closed: readonly string[]): OpenedAt {
  if (!closed.some((id) => id in openedAt)) return openedAt
  const next = { ...openedAt }
  for (const id of closed) delete next[id]
  return next
}
