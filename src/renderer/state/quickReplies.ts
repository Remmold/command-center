/** Andreas's most typed prompts across his sessions, as found in his transcripts. */
export const DEFAULT_QUICK_REPLIES: readonly string[] = ['yes', 'continue', 'status?', 'commit and push', 'pause at the next safe point']

export const MAX_QUICK_REPLIES = 8

/** The settings text, one reply per line, as the list the chat shows: trimmed, no blanks or repeats, at most eight. */
export function parseQuickReplies(text: string): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const reply = line.trim()
    if (!reply || seen.has(reply)) continue
    seen.add(reply)
    out.push(reply)
  }
  return out.slice(0, MAX_QUICK_REPLIES)
}
