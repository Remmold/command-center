# 07 — Progress

## Done

- Added `src/main/agy/auth.ts` (`getGoogleAuthStatus` via `agy login --status`, `signInGoogle` via `agy login`), storing no Google credentials.
- Wired `GOOGLE_AUTH_STATUS` and `GOOGLE_AUTH_SIGN_IN` through `src/shared/ipc-channels.ts`, `src/shared/types.ts`, `src/preload/index.ts`, and `src/main/ipc.ts` (triggering `usage.refresh('google')` upon successful sign-in).
- Added a **Google** section (`GoogleAccountGroup`) to `src/renderer/components/settings/AccountsSettings.tsx` leaving all Claude account rows and controls unchanged:
  - `not-installed`: explains agy is not installed, provides a Quickstart link (`https://antigravity.google/docs/cli`, opening in the browser via `guardAppWindow`) and a Check button.
  - `signed-out`: provides a **Sign in** button running `agy login`, shows signing-in state, refreshes status when done, and displays any sign-in error inline.
  - `signed-in`: shows the signed-in status detail from `agy login --status`.
- Added unit tests in `src/main/agy/auth.test.ts` (5 tests covering missing agy, signed-in, signed-out, sign-in success, and sign-in failure against `tools/fake-agy`).

## Verification

- `pnpm quick` passed (`tsc --noEmit` node + web, 209/209 test files, 1964 passed, 2 skipped).
