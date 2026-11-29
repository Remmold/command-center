# 01: The chat sometimes stops following new output to the bottom

**What to build:** the chat transcript reliably follows a new long answer to the bottom, so the "chat rendering" UI test never fails on it.

**Blocked by:** None (can start immediately)

**Status:** resolved

Seen on 2026-11-28:
- `e2e/chat.spec.ts:681` failed in 1 of 13 runs on main `c4815e9`, and the same on the model3d branch. The gap to the bottom read 1012.7 px where the test expects under 50.
- `e2e/chat.spec.ts:843` ("follows new output across a trip to Media") failed once in 13 runs on the branch, with a 296 px gap.

- [x] Root cause of the missed follow found and fixed
- [x] The "chat rendering" test passes 20 runs in a row (`--repeat-each=20`)

## Comments

2026-11-28 (overnight): root cause is the browser's scroll anchoring. The transcript renders messages lazily (`content-visibility: auto`, estimated 160 px until first painted). When a message above the viewport settles below its estimate, Chrome's scroll anchoring moves the box up to keep the visible message still. That scroll up looks like the reader leaving the bottom, so following stops and the rest of the reply lands below the fold (the 1012 px gap). Fix: the follow hook turns anchoring off (`overflow-anchor: none`) while it follows and back on once the reader scrolls up, so a reader's place still holds while messages settle. Not reproduced in 15 baseline runs, so the proof is a repeat run: the full UI suite passed once with the fix; the 20-in-a-row run was cut short by an unrelated selector clash (fixed) and still needs doing with nothing else busy on the machine.

2026-11-29: `--repeat-each=20` on the chat rendering test: 20 passed (7.5 min). The full UI suite is 17 of 17 green with no rerun.
