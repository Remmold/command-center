# 08: Whole-branch review and full check

**Status:** ready-for-agent
**Blocked by:** 03, 04, 05, 06, 07

Run in a fresh session. Review `git diff c38e7e2..HEAD` without trusting earlier reports: process cleanup, approvals (nothing runs unasked because of the app), Claude behaviour unchanged, and each user story in `spec.md` against `story-map.md`. Then fix what is real and run `pnpm quick` and `pnpm e2e`.

## Acceptance criteria

- [ ] Every story has a passing test, or is listed for Andreas to check by hand.
- [ ] `pnpm quick` and `pnpm e2e` green.
- [ ] Lane 2 steps written to `.scratch/gemini/lane2.md`.
