import type { AskKind } from '../../shared/workStatus'

/** Ties at the same position go to the earlier rule, so "review the spec" counts as approve. */
const RULES: readonly (readonly [AskKind, RegExp])[] = [
  ['approve', /\b(?:approve|sign[- ]?off|ok(?:ay)?|accept|lgtm|(?:review|read) (?:the |this )?(?:spec|plan|wording|text))\b/i],
  ['review', /\b(?:review|merge|pull request|PR)\b/i],
  ['test', /\b(?:re-?test|test|try|verify|check|play|confirm)\b/i],
  ['tell', /\b(?:tell|send|message|ping|notify|let \S+ know|e-?mail|post)\b/i],
  ['decide', /\b(?:decide|choose|pick|which)\b/i],
  ['run', /\b(?:run|re-?start|start|install|deploy|launch|reboot|re-?build|build|update|quit)\b/i]
]

/**
 * The kind a TL;DR step most likely is, by the earliest keyword it holds: "Restart the server, then test port 4175" is
 * run. A step with no keyword is reply.
 */
export function guessAskKind(text: string): AskKind {
  let best: AskKind = 'reply'
  let at = Infinity
  for (const [kind, pattern] of RULES) {
    const found = text.search(pattern)
    if (found >= 0 && found < at) {
      best = kind
      at = found
    }
  }
  return best
}
