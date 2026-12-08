# 03 Dashboard "Your turn": asks grouped by kind

**Status:** ready-for-agent
Blocked by: 02

## What to build

Replace the Dashboard's "Needs you" section (`src/renderer/components/dashboard/DashboardView.tsx`, data in `src/renderer/state/dashboard.ts` / `useDashboard.ts`) with **Your turn**, grouped by kind in this order: Approve, Answer, Test, Tell, Decide, Run, Review, Reply. Empty groups are hidden.

Sources, merged:
1. Board asks (ticket 02).
2. App-known waits: a pending tool permission or plan approval → Approve; an AskUserQuestion → Answer. The existing Approvals panel stays unchanged.
3. Fallback: a hosted session in `your-turn` with no work-status block since its last user message → its TL;DR steps (`yourTurnSteps` in `src/renderer/state/yourTurn.ts`) sorted by a new pure keyword classifier (falls back to Reply), marked "guessed".

Each row: ask text, stream name (if any), repo/worktree tag, session title, waited time. Buttons:
- **Open chat**: opens the session in the chat drawer, as Needs you rows do today.
- **Done** (board asks and guessed steps): sends `Done: <ask text>` to that session through the normal send path (queued like typed input while running). Hidden when the session is not hosted.
- **Open test flow** on Test asks when the session has a test flow (existing test-flow pane).

Seen state: record per session when its chat was last opened (drawer or Work). An ask first seen before that is dimmed and sorted after unseen asks in its group. Persist like other renderer UI state.

Tray badge, notifications and Ctrl+Shift+J stay as today.

## Acceptance

- Pure merge/grouping/sorting and the keyword classifier unit-tested (each kind, fallback, guessed flag, seen ordering).
- `pnpm quick` green.
