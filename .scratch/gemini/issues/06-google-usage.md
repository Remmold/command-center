# 06: Google limits in the usage view

**Status:** ready-for-agent
**Blocked by:** 01

Read `agy usage --json` (sample: `.scratch/gemini/usage-reply.json`). Claude's side: `src/main/usage/` (`service.ts`, `refreshPlan.ts`, `usageReply.ts`), `state/usageModel.ts`, `components/UsageStrip.tsx`, `AccountUsage.tsx`. Percent used = `(1 - remaining_fraction) * 100`.

## Acceptance criteria

- [ ] Every group agy reports shows with its 5-hour and weekly window, percent used and reset time (a missing reset time is left out).
- [ ] Refreshes on the same schedule and Refresh button as Claude.
- [ ] No agy or signed out: no Google entry, no error noise, Claude usage unchanged (test).
- [ ] A malformed reply keeps the last reading and marks it, as for Claude.
- [ ] `pnpm e2e` green.
