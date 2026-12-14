# 05: Resume, images, CLAUDE.md

**Status:** ready-for-agent
**Blocked by:** 02

Keep the ACP session id where the Claude session id is kept (`state/projectViewsStore.ts`), with the provider. The transcript is the app's own chat history (`src/main/chatHistory/`, ADR 0003); resume with `session/resume` so nothing is appended twice. Images go as ACP image blocks. Append to agy's system prompt (shape: see `research.md`): the user's `~/.claude/CLAUDE.md`, the workspace's `CLAUDE.md`, and `SESSION_INSTRUCTIONS` from `ipc.ts`.

## Acceptance criteria

- [ ] After a restart the transcript shows once and the next prompt continues the conversation.
- [ ] A failed resume says so and offers a fresh session, as for Claude.
- [ ] A pasted image reaches agy.
- [ ] Both CLAUDE.md files and the session instructions are appended; a missing file is skipped (test).
