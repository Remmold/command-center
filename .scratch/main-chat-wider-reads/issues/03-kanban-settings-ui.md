# 03: Settings, Main chat: kanban projects, Refresh and status

**What to build:** in Settings, Main chat, Andreas adds and removes kanban projects, presses Refresh, and sees each project's state. One UI scenario covers the whole Main chat section on a fake glab. Spec: `.scratch/main-chat-wider-reads/spec.md`; ADR 0012.

**Blocked by:** 01 (the section and its memory list), 02 (settings, refresh and status through IPC).

**Status:** ready-for-agent

- [ ] **Settings, Main chat section** (spec, word for word): "the kanban project list with add (URL plus a workspace choice) and remove; per project its last fetch time, card count and last error; a Refresh button; a one-line note that the app reads GitLab only through glab, read-only, and how to log in (`glab auth login --hostname <host>` with a read_api personal access token)."
- [ ] A project whose workspace no longer exists stays in the list and shows "workspace removed".
- [ ] Removing a project deletes its snapshot file (02's behaviour, reached from the UI).
- [ ] A Refresh press during a running refresh waits for it and starts no second run; the button shows that a refresh is running.
- [ ] **Fake glab** for tests beside the fake CLI, selected with `CC_GLAB_BIN`: it answers the token check (scopes chosen per test) and the GraphQL queries from recorded fixtures, and makes no network call.
- [ ] **UI scenario** (one, the 20th of the 20-scenario budget; check with `pnpm e2e:count`):
  - the Main chat section lists the exposed memory folders with file counts;
  - adding a kanban project and pressing Refresh shows its card count and fetch time;
  - a write-scoped fake token shows the refusal message: "glab's token for <host> can write or can't be checked; log glab in with a personal access token that has only the read_api scope."
  - It stays within the 200 s suite budget.
