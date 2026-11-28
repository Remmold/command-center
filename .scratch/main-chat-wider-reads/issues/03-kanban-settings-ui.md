# 03: Settings, Main chat: kanban projects, Refresh and status

**What to build:** in Settings, Main chat, Andreas adds and removes kanban projects, presses Refresh, and sees each project's state. One UI scenario covers the whole Main chat section on a fake glab. Spec: `.scratch/main-chat-wider-reads/spec.md`; ADR 0012.

**Blocked by:** 01 (the section and its memory list), 02 (settings, refresh and status through IPC).

**Status:** resolved

- [x] **Settings, Main chat section** (spec, word for word): "the kanban project list with add (URL plus a workspace choice) and remove; per project its last fetch time, card count and last error; a Refresh button; a one-line note that the app reads GitLab only through glab, read-only, and how to log in (`glab auth login --hostname <host>` with a read_api personal access token)."
- [x] **Error reasons** (conductor amendment, 2026-11-28, from the Settings choice Andreas approved: "last error (glab missing, not logged in, offline)"): ticket 02 records the scope refusal for every failed token check. Narrow it so each reason reads as what happened:
  - glab can't be started (not found) → "glab is not installed or not on PATH; install it with winget install GLab.GLab, then log in with a read_api token."
  - a glab call times out (60 seconds) → "glab did not answer within 60 seconds (offline?)."
  - any other glab failure (non-zero exit, unreadable output) → "glab failed: <first line of its error output>".
  - The token check answered and showed a write scope, or no scopes, or GitLab refused the check (not logged in, OAuth token) → the spec's refusal, unchanged: "glab's token for <host> can write or can't be checked; log glab in with a personal access token that has only the read_api scope."
  - In every case nothing is fetched and the cards are kept. Unit tests in the kanban refresh seam for each reason.
- [x] Tick ticket 02's two IPC criteria (Kanban settings, Refresh schedule) once this ticket's UI scenario runs them, and set 02 to `resolved` with a progress line.
- [x] A project whose workspace no longer exists stays in the list and shows "workspace removed".
- [x] Removing a project deletes its snapshot file (02's behaviour, reached from the UI).
- [x] A Refresh press during a running refresh waits for it and starts no second run; the button shows that a refresh is running.
- [x] **Fake glab** for tests beside the fake CLI, selected with `CC_GLAB_BIN`: it answers the token check (scopes chosen per test) and the GraphQL queries from recorded fixtures, and makes no network call.
- [x] **UI scenario** (one, the 20th of the 20-scenario budget; check with `pnpm e2e:count`):
  - the Main chat section lists the exposed memory folders with file counts;
  - adding a kanban project and pressing Refresh shows its card count and fetch time;
  - a write-scoped fake token shows the refusal message: "glab's token for <host> can write or can't be checked; log glab in with a personal access token that has only the read_api scope."
  - It stays within the 200 s suite budget.

Notes (03, 2026-11-28):
- "GitLab refused the check" is read from glab's own output: an `HTTP 4xx`, or `401 Unauthorized` / `403 Forbidden` / `404 Not Found`, in its error output or answer. Any other non-zero exit is "glab failed: <first line>".
- Unreadable output has no error output of its own, so it reads "glab failed: its answer is not JSON". GraphQL errors and a missing project keep ticket 02's wording ("GitLab answered: …", "GitLab has no project … that this login can see").
- "workspace removed" and Remove deleting the file are checked in the UI scenario; the UI suite now always runs the fake glab (`CC_GLAB_BIN` set by the harness, refused otherwise), so no test can reach a real glab.
