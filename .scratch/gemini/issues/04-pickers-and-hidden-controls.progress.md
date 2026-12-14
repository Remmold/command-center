# 04 — Progress

## Done

- Handled Google control requests in `src/main/agy/session.ts` and mode mapping (`toAcpMode`/`fromAcpMode`) in `src/main/agy/translate.ts`:
  - Applies initial `model`, `effort`, and `permissionMode` during `startHandshake` via `session/set_config_option` and `session/set_mode`.
  - Handles `get_settings`, `apply_flag_settings` (`model`, `effortLevel`), and `set_permission_mode` (`default`, `acceptEdits`, `auto`, `plan`).
  - Refuses `bypassPermissions` and answers every other unsupported control subtype with a clear `"Not supported in Google sessions: ..."` error.
- Kept Google model state isolated from Claude defaults:
  - `src/main/claude/manager.ts` tags Google sessions with `profileId: 'google'`.
  - `src/renderer/state/modelStore.ts` stores Google models in `googleModels` without touching Claude's `cachedModels`, `modelsByProfile`, `defaultByProfile`, or `settingsByProfile`.
  - `src/renderer/state/useModelChoice.ts` reads `googleModels` for Google sessions and skips `loadDefaults`; `ChatView.tsx` never calls `recordPick`, `saveDefaults`, or `setDefaultPermissionMode` for Google picks.
- Added `availableModesForProvider` (`src/renderer/state/permissionModes.ts`) restricting Google sessions to Default, Accept edits, Auto, Plan (never Bypass).
- Added `providerControls` (`src/renderer/components/chat/providerControls.ts`) and wired `ChatView.tsx`, `MediaTabs.tsx`, `InputBox.tsx`, and `SessionHeader.tsx` to hide Context view (`ContextPie`, `ContextDialog`, `McpDialog`), Subagent view (`Agents` tab, `AgentsStillWorking`), Slash menu (and `/ commands` hint, Claude-only menu items), Account switching (`HostedAccountBadge`, `AccountMismatchNotice`), Remote Control (`RemoteControlPill`, `/remote-control`), Thinking toggle, and Teleport in Google sessions while leaving Claude sessions unchanged.
- Added tests in `src/main/agy/session.test.ts` and `src/renderer/state/googleControls.test.ts`.

## Verification

- `pnpm quick` passed (`tsc --noEmit` node + web, 207/207 test files, 1954 passed, 2 skipped).
