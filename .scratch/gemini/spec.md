# Google sessions (Gemini and more, through agy)

**Status:** ready-for-agent

Facts and decisions: `research.md` beside this file. Architecture: ADR 0013.

## Problem Statement

Andreas is about to hit his Claude limit. He has a Google account with its own quota, but Command Center can only run Claude.

## Solution

A workspace can be set to Google. New session there opens the same chat view, run by the Antigravity CLI (`agy`) signed in as him. The usage view shows Google's limits next to Claude's.

## User Stories

1. As Andreas, I see in Settings whether agy is installed and signed in, and can start its browser sign-in from there, so that connecting Google takes no terminal.
2. As Andreas, I set a workspace's default provider to Claude or Google, so that each project uses the one I chose. Unset means Claude.
3. As Andreas, New session uses the workspace's default provider, and I can start one on the other provider without changing the default.
4. As Andreas, a session shows which provider it runs on, and keeps it for life, whatever the default changes to.
5. As Andreas, I send a prompt and watch the reply stream in, so that it reads like a Claude chat.
6. As Andreas, I attach images to a prompt as in a Claude chat.
7. As Andreas, I see tool calls as tool rows, with output and file diffs.
8. As Andreas, I approve or deny a tool in the chat or the approval inbox. Deny lets the model carry on or stop as it does for Claude.
9. As Andreas, the session status (Running, Needs approval, Your turn, Idle) and notifications work as for Claude.
10. As Andreas, Stop interrupts the turn and leaves the session usable.
11. As Andreas, I pick any model agy offers (Gemini, and the Claude models Google serves) and its thinking level, at start or mid-session.
12. As Andreas, I pick the permission mode: Default, Accept edits, Auto, Plan. Bypass is not offered.
13. As Andreas, after an app restart my Google session shows its transcript and the next prompt continues the same conversation.
14. As Andreas, a Google session follows my global and project CLAUDE.md, so that any project behaves as I expect.
15. As Andreas, the usage view shows every limit group agy reports, 5-hour and weekly, percent used and reset time, refreshed like Claude's.
16. As Andreas, when agy is missing, signed out or out of quota, the chat says so plainly and Claude sessions are unaffected.
17. As Andreas, closing a session or quitting the app leaves no agy process behind.
18. As Andreas, controls only Claude supports (context view, subagent view, slash menu, account switching, remote control, teleport) are hidden in a Google session, so that nothing is a dead button.

## Implementation Decisions

- One ACP client module in the main process offers the same operations as the Claude session (start, send, control, interrupt, kill) and emits the same event and exit callbacks. The session manager picks which one to create from the session's provider. No renderer branch on raw ACP messages.
- Translation, ACP to Claude events: message chunks to partial text deltas and a final assistant message; thought chunks to thinking deltas; tool calls to tool use blocks and their updates to tool results; end of turn to a result; the session start to an init.
- Tool names are mapped to Claude's (run command to Bash, write and edit to Write and Edit, read to Read) where the fields fit, so existing tool rows and approval labels apply. Unknown tools keep their own name.
- `session/request_permission` goes through the existing approval broker; the answer picks the offered allow-once or reject-once option.
- Control requests: set model and thinking level, set permission mode and interrupt map to the ACP calls. Any other control request answers with a clear "not supported" error.
- Resume uses the ACP session id, kept where the Claude session id is kept today, with the provider beside it. The app's chat history (ADR 0003) is the transcript, so history agy replays is not appended again.
- CLAUDE.md contents and the app's session instructions are appended to agy's system prompt (the server advertises `systemPrompt.append`; its exact request shape is unverified and ticket 01 proves it).
- agy is located at its install folder, not only PATH; `CC_AGY_BIN` overrides it for tests.
- Usage: a reader runs `agy usage --json` and parses groups and buckets. It reads on the same schedule as Claude usage. No agy, or signed out, means no Google entry.
- One Google account. agy keeps the credentials; the app stores none.
- Skills and hooks configured for Claude do not exist in a Google session.

## Testing Decisions

- One seam: a fake agy (`tools/fake-agy`, set by `CC_AGY_BIN`) that replays recordings of the real one, like the fake Claude. Tests drive the session manager's public operations and assert the emitted events, approvals and exit.
- The usage parser is tested on the recorded `usage-reply.json`.
- One UI scenario: set a workspace to Google, start a session, approve a command, see the reply. The suite stands at 18 of 20.
- Tests never call real agy. Recording new fixtures uses a few one-line real prompts.

## Out of Scope

Several Google accounts; past agy sessions started outside the app; drift checks and 3D jobs on Google; Claude-only views (story 18); Gemini API keys and Google Cloud sign-in; installing agy from the app.

## Further Notes

- agy decides what needs approval. In the probe, a shell command asked, but a file write inside the folder ran without asking in Default mode. Ticket 01 finds out why and whether the app can make writes ask.
- Terms of use and limits of the Google plan are Google's; the app only runs the official CLI.
