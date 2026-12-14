# 02: Set a workspace to Google and get a reply

**Status:** ready-for-agent
**Blocked by:** 01

The first thin path end to end. Where things are:
- Session: `src/main/claude/session.ts` (`ClaudeSession`), `src/main/claude/manager.ts` (`ClaudeManager`: the public operations to keep), start handler `IPC.CLAUDE_START` in `src/main/ipc.ts`.
- Events the renderer draws: `src/renderer/components/chat/ChatView.tsx` (`handleEvent`), types in `src/shared/types.ts`. Real Claude examples: `src/main/claude/fixtures/*.jsonl`.
- Workspaces: `src/main/workspaces/store.ts`. New session: `src/renderer/state/projectViewsStore.ts`, `components/work/SessionList.tsx`, `SessionLauncher.tsx`.

Build an ACP client and a Google session (new folder `src/main/agy/`) with the same operations and callbacks as `ClaudeSession`; `ClaudeManager` picks by provider. Translate message and thought chunks, end of turn and errors into Claude's event shapes (ADR 0013). No renderer code reads ACP. Locate `agy` at `%LOCALAPPDATA%\agy\bin\agy.exe`, then PATH; `CC_AGY_BIN` overrides.

## Acceptance criteria

- [ ] Workspace settings has a default provider (Claude / Google); unset means Claude and Claude sessions behave exactly as before.
- [ ] New session uses the default; the other provider can be picked without changing it.
- [ ] A session shows its provider and keeps it when the default changes.
- [ ] A prompt streams a reply; status goes Running then Your turn.
- [ ] Stop cancels the turn (`session/cancel`); the next prompt works.
- [ ] agy missing or signed out: the chat says so in plain words. A test shows Claude sessions still start then.
- [ ] Closing the session or quitting leaves no agy process (whole tree).
