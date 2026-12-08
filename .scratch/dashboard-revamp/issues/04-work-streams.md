# 04 Dashboard "Work streams" table

**Status:** ready-for-agent
Blocked by: 02

## What to build

A **Work streams** section under Your turn: one row per board stream with name, where, state pill, now, next, waiting on, updated-ago, and the repo tag of the session that last wrote it.

- Sort: waiting on the user (state `waiting for you`, or `waiting` of `me`/`you`/starting with `me `) first, then active states, then `blocked`, then `done`. Stale rows greyed with a "stale" marker.
- Clicking a row opens the last-writing session in the chat drawer when it is still hosted; otherwise the row says "session closed" and does nothing.
- `http://localhost:<port>` / `127.0.0.1` URLs inside `where` are clickable and open in the default browser through the existing external-open path (localhost only; offline rule).
- Empty state: one muted line saying sessions publish streams with a status block.

## Acceptance

- Pure sort/stale/URL-extraction functions unit-tested.
- `pnpm quick` green.
