# 01: Record agy and build a fake of it

**Status:** ready-for-agent
**Blocked by:** None

`tools/fake-agy/` lets every later ticket test without real `agy`, the way `tools/fake-claude/` does for Claude (read its README first). Start from the probe `.scratch/gemini/acp-turn.mjs` and its log `acp-turn.jsonl`.

Also settle two unknowns and write the answers into `research.md`:
- The request shape of the system prompt append (`agentCapabilities._meta.antigravity.systemPrompt.append`). Prove it: append "End every reply with the word PINEAPPLE" and see it happen. Read ACP docs or agy's own error messages; do not assume.
- Why a file write inside the folder ran without a permission request in `default` mode, and whether any mode or setting makes writes ask. Do not change Andreas's `~/.gemini` settings; use `--settings` for experiments.

## Acceptance criteria

- [ ] Recordings of: initialize, session/new, a text turn, a command with permission allowed, the same denied, a cancelled turn, session/resume, an error (bad model or signed out).
- [ ] `tools/fake-agy/fake-agy.mjs` replays them over stdio, scripted like the fake Claude, and also answers `usage --json` and `login --status`; documented in its README.
- [ ] A Vitest test drives the fake through a full turn with a permission request.
- [ ] Both unknowns answered in `research.md`.
- [ ] Recordings hold no email address or token.
