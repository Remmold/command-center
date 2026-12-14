# 04: Model, thinking level, mode; hide Claude-only controls

**Status:** resolved
**Blocked by:** 02

`session/new` returns `modes` and `configOptions` (model, thought_level, mode); see the recordings. The chat's pickers live around `ChatView.tsx` (`switchSessionMode`, `apply_flag_settings`), `state/modelStore.ts`, `state/permissionModes.ts`. Handle those control requests in the Google session; answer any other with a clear "not supported" error.

## Acceptance criteria

- [x] Every model agy lists is offered, at start and mid-session, with its thinking level.
- [x] Modes: Default, Accept edits, Auto, Plan (`default`, `accept-edits`, `auto`, `plan`). Bypass is not offered and cannot be set.
- [x] A Google pick never changes Claude's saved defaults in any `settings.json` (test).
- [x] Context view, subagent view, slash menu, account switching, remote control and teleport are hidden in a Google session and unchanged in a Claude one.
