# 04: Model, thinking level, mode; hide Claude-only controls

**Status:** ready-for-agent
**Blocked by:** 02

`session/new` returns `modes` and `configOptions` (model, thought_level, mode); see the recordings. The chat's pickers live around `ChatView.tsx` (`switchSessionMode`, `apply_flag_settings`), `state/modelStore.ts`, `state/permissionModes.ts`. Handle those control requests in the Google session; answer any other with a clear "not supported" error.

## Acceptance criteria

- [ ] Every model agy lists is offered, at start and mid-session, with its thinking level.
- [ ] Modes: Default, Accept edits, Auto, Plan (`default`, `accept-edits`, `auto`, `plan`). Bypass is not offered and cannot be set.
- [ ] A Google pick never changes Claude's saved defaults in any `settings.json` (test).
- [ ] Context view, subagent view, slash menu, account switching, remote control and teleport are hidden in a Google session and unchanged in a Claude one.
