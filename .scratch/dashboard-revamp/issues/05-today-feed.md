# 05 Dashboard "Today" feed

**Status:** ready-for-agent
Blocked by: 02

## What to build

A **Today** section: newest first, capped around 40, merging
- board change-log entries (stream created, state moved, new `now` line), and
- commits from the last 6 hours in every workspace/worktree with a hosted session (`git log --since=6.hours` in main, at most once a minute and on window focus, never per render; failures and non-git folders skipped silently). Show time, worktree tag, subject.

Git work stays in main behind one IPC request.

## Acceptance

- Merge/sort and git-log line parsing are pure and unit-tested.
- `pnpm quick` green.
