# Brief: building Google sessions

You are implementing one ticket in this repo. Work in this folder, on branch `feature/gemini`.

## Which ticket

The lowest-numbered file in `.scratch/gemini/issues/` whose status is not `resolved` and whose blockers are all `resolved`. A `blocked` one: tell Andreas why and stop. Do one ticket, then stop.

## Read first

`CLAUDE.md`, `.scratch/gemini/spec.md`, `.scratch/gemini/research.md`, `docs/adr/0013-a-google-session-speaks-claudes-events.md`, `GLOSSARY.md`, then your ticket. Earlier tickets' progress files (`issues/*.progress.md`) hold lessons.

## Rules

- Set `**Status:** in-progress` in the ticket before your first edit.
- Write a failing test first, then the code. Test through public behaviour.
- Run `pnpm quick` after each round. It must be green. Never use `--no-verify`, never weaken or delete a test to get green.
- A ticket that changes something every chat or screen shows also runs `pnpm e2e` once.
- Tests never call the real `agy` or `claude`. Recording a fixture may use real `agy` with a few one-line prompts, in a new empty temp folder.
- Short comments only, where the why is not obvious. No narrative comments.
- About 30 tracked files are CRLF: keep their line endings.
- Change only what the ticket needs. A decision the spec and ticket don't settle: stop and ask Andreas.
- Never push, never post anything, never `git stash`, reset or checkout another branch.
- After 3 failed attempts at the same red, set `**Status:** blocked — <why>` and report.
- Do not start the app (`pnpm dev`) without asking: the installed Command Center must be quit first.

## Finishing

1. Review `git diff` for this ticket against the ticket, the spec and `CLAUDE.md`; fix what you find.
2. Tick each met criterion (`- [x]`). Set `**Status:** resolved`, or `built — <what a person must check>` if a criterion needs a running app.
3. Write `issues/NN-<slug>.progress.md`: 3 lines (done, what the next ticket should know, open problems). Add `- NN <status>: <what> — <commit>` to `progress.md`.
4. In `story-map.md`, fill the test name for your stories.
5. Commit everything of yours. Report in under 10 lines, with the Lane 2 steps (what Andreas should try in the app).
