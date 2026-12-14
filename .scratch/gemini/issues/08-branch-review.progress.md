# 08 — Progress

## Review findings & fixes

- **Process cleanup (`src/main/usage/googleUsage.ts`):** Found two edge cases in `probeGoogleUsage`:
  1. Timeout used `child.kill()` instead of `killTree(child.pid)`, which could leave child processes alive on Windows if `agy usage --json` hung. Switched to `killTree`.
  2. Handled `child.on('exit', ...)` instead of `child.on('close', ...)`, which on Windows can fire before stdout streams finish flushing. Switched to `close`.
- **Approvals:** Verified `agy` is never launched with `--dangerously-skip-permissions`, `bypassPermissions` is never offered and always refused by `GoogleSession`, `session/request_permission` always routes through `ApprovalBroker`, and missing/failed handlers reject safely (`reject_once` / `cancelled`).
- **Claude isolation:** Verified `modelStore.ts` keeps Google models in `googleModels` without touching Claude's `cachedModels`, `modelsByProfile`, `defaultByProfile`, or `settings.json`; `UsageStrip.tsx` adds Google separately from `useUsageEntries` so `AccountSwitcher` never lists Google; `ChatView.tsx` and `SessionHeader.tsx` leave Claude sessions unchanged.
- **Fixtures & sanitization:** Verified zero personal paths, emails, or tokens in `src/main/agy/fixtures/` and `tools/fake-agy/`.
- **Story map & Lane 2:** All 18 stories in `spec.md` are mapped to passing tests in `story-map.md`; live manual checks against real `agy` written to `.scratch/gemini/lane2.md`.
