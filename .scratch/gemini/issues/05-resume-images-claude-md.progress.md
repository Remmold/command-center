# 05 — Progress

## Done

- Added `src/main/agy/systemPrompt.ts` (`buildGoogleSystemPrompt`) reading `~/.claude/CLAUDE.md`, `<cwd>/CLAUDE.md`, and `SESSION_INSTRUCTIONS` (skipping missing/empty files cleanly and deduplicating identical paths).
- Wired `buildGoogleSystemPrompt` in `src/main/ipc.ts` (`CLAUDE_START` for `provider === 'google'`) and passed `systemPromptAppend` through `ClaudeManager` into `GoogleSession`.
- Updated `GoogleSession` (`src/main/agy/session.ts`) and `src/main/agy/translate.ts`:
  - Sends `_meta.antigravity.systemPrompt.append` on both `session/new` and `session/resume`.
  - Calls `session/resume` when `resumeSessionId` is set (without replaying prior messages; the app's own chatHistory keeps the transcript once).
  - Emits `subtype: 'resume_failed'` with plain-words wording (`formatAgyResumeError`) when `session/resume` fails (preserving `claudeSessionId` on signed-out errors so signing in later still resumes).
  - Maps pasted base64 images (and plain-text attachments) to ACP prompt blocks via `toAcpPromptBlocks`.
- Updated `ChatView.tsx` so `resume_failed` clears the stale `claudeSessionId` and offers a `start fresh` action on the error banner.
- Added tests in `src/main/agy/systemPrompt.test.ts` and `src/main/agy/session.test.ts`.

## Verification

- `pnpm quick` passed (`tsc --noEmit` node + web, 208/208 test files, 1959 passed, 2 skipped).
