# 06 UI scenario and ship gate

**Status:** ready-for-agent
Blocked by: 03, 04, 05

## What to build

- One Playwright scenario (budget: 17 of 20 used): the fake CLI replies with a work-status block holding a `tell` ask; the Dashboard shows it under Tell and the stream under Work streams; pressing Done sends `Done: <ask>` to that session. Add the fake script per `tools/fake-claude/README.md`.
- Full check: build, `pnpm quick`, `pnpm e2e`.
