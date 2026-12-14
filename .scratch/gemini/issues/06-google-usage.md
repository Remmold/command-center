# 06: Google limits in the usage view

**Status:** resolved
**Blocked by:** 01

Read `agy usage --json` (sample: `.scratch/gemini/usage-reply.json`). Claude's side: `src/main/usage/` (`service.ts`, `refreshPlan.ts`, `usageReply.ts`), `state/usageModel.ts`, `components/UsageStrip.tsx`, `AccountUsage.tsx`. Percent used = `(1 - remaining_fraction) * 100`.

## Acceptance criteria

- [x] Every group agy reports shows with its 5-hour and weekly window, percent used and reset time (a missing reset time is left out).
- [x] Refreshes on the same schedule and Refresh button as Claude.
- [x] No agy or signed out: no Google entry, no error noise, Claude usage unchanged (test).
- [x] A malformed reply keeps the last reading and marks it, as for Claude.
- [x] `pnpm e2e` green.
