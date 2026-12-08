# 01 Work-status block: format, instructions, chat chip

**Status:** ready-for-agent

Spec: `../spec.md` (section "The block").

## What to build

- `src/shared/workStatus.ts`: a pure parser and writer for the four-backtick `work-status` fenced block. Fields: `stream`, `where`, `state`, `now`, `next`, `waiting` (each one line, all but `stream` optional) and any number of `ask: <kind> | <text>` lines. Unknown kinds become `reply`; unknown states are kept as written. A reply may hold several blocks; return them all in order. Reuse the fence detection in `src/shared/actionBlocks.ts` where it fits, but this is not a pressable card.
- Instruction text appended to `SESSION_INSTRUCTIONS` (`src/shared/freshSession.ts`, sent via `--append-system-prompt` in `src/main/ipc.ts`). Keep it short (about 300 tokens): write a block at the end of a turn only when a stream's state/now/next/waiting changed or an ask for the user appeared or cleared; the block is the stream's full current state (an ask left out is cleared); one line for `now`; any session may update any stream by its exact name; list the states and ask kinds with a few words each; asks are only things the user must do themselves (test, tell a person, approve a spec/plan/wording, decide, run/restart, review/merge, reply). The opening sentence of `SESSION_INSTRUCTIONS` talks about pressable cards; reword minimally so the work-status block reads as a status note, not a card.
- In the chat, a work-status block renders as a compact one-line chip "Status updated: <stream> · <state>" (plus the asks count if any), expandable to show the fields. It must not render as raw text or as a pressable card.

## Acceptance

- Unit tests for the parser: single block, several blocks, repeated asks, missing optional fields, unknown kind → reply, block among other text, malformed block ignored without throwing, CRLF input.
- Writer round-trips through the parser.
- `pnpm quick` green.
