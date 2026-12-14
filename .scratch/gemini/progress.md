# gemini

Base commit: c38e7e2

- 01 resolved: recorded sanitized agy 1.5.30 ACP fixtures, built `tools/fake-agy/` (ACP stdio, `usage --json`, `login --status`, scripts, README, 11 Vitest tests), and settled `systemPrompt.append` and write-permission unknowns in `research.md` — 50869d0
- 02 resolved: built `src/main/agy/` (locator, ACP client, event translator, GoogleSession), wired `ClaudeManager` + IPC by provider, added workspace default provider picker, alternate-provider New chat picks, and Google badges (204/204 unit, 18/18 e2e) — 6b9389c
