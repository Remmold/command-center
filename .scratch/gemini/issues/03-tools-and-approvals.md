# 03: Tool rows and approvals

**Status:** ready-for-agent
**Blocked by:** 02

Translate `tool_call` / `tool_call_update` into tool use and tool result, and `session/request_permission` into the existing approval broker (`src/main/claude/approvals.ts`, UI `components/chat/ApprovalPrompt.tsx`). Map `run_command` to Bash, `write_file`/edit to Write/Edit, read to Read, with Claude's input field names, so existing rows and labels work. Unknown tools keep their name.

## Acceptance criteria

- [ ] Commands show output; file changes show as diffs.
- [ ] Allow and Deny work from the chat and the approval inbox; status shows Needs approval.
- [ ] A test proves a denied command is answered with the reject option, and that nothing is ever auto-allowed by the app.
- [ ] Stop while an approval is open cancels it and removes it from the inbox.
- [ ] One UI scenario in `e2e/` (suite goes to 19 of 20): set a workspace to Google, start a session, allow a command, see the reply. `pnpm e2e` green.
