# gemini

Base commit: c38e7e2

- 01 resolved: recorded sanitized agy 1.5.30 ACP fixtures, built `tools/fake-agy/` (ACP stdio, `usage --json`, `login --status`, scripts, README, 11 Vitest tests), and settled `systemPrompt.append` and write-permission unknowns in `research.md` — 50869d0
- 02 resolved: built `src/main/agy/` (locator, ACP client, event translator, GoogleSession), wired `ClaudeManager` + IPC by provider, added workspace default provider picker, alternate-provider New chat picks, and Google badges (204/204 unit, 18/18 e2e) — 6b9389c
- 06 resolved: parsed `agy usage --json` in `src/main/usage/googleUsage.ts`, scheduled Google in `UsageService` (omitted quietly when missing/signed out, last reading kept + error marked on malformed reply), rendered every group's 5h/weekly bars in `UsageStrip` & `AccountUsagePanel`, and guarded `e2e/harness.ts` with fake-agy (205/205 unit, 18/18 e2e) — 077c5c5
- 03 resolved: mapped ACP tools (`run_command`/`write_file`/`edit_file`/`read_file` to `Bash`/`Write`/`Edit`/`Read` + diffs), routed `session/request_permission` through `ApprovalBroker` (never auto-allowing, cancelling open approvals on Stop), and added `e2e/google.spec.ts` (19 of 20) — 7fcb7fe
- 04 resolved: wired Google model/effort/mode pickers via `session/set_config_option` & `session/set_mode` (refusing bypass & unsupported controls), isolated Google models from Claude `settings.json` defaults, and hid Context, Subagents, Slash menu, Account switching, Remote Control, Thinking toggle, and Teleport in Google sessions (207/207 unit) — 6be2c11
- 05 resolved: implemented `session/resume` (without duplicating history, clearing stale id + offering `start fresh` on `resume_failed`), forwarded pasted images as ACP image blocks, and built `buildGoogleSystemPrompt` appending `~/.claude/CLAUDE.md`, `<cwd>/CLAUDE.md`, and `SESSION_INSTRUCTIONS` via `_meta.antigravity.systemPrompt.append` (208/208 unit) — 29b4822
