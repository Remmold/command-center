# 02: The app writes a read-only kanban snapshot through glab

**What to build:** for each **kanban project** in the kanban settings file, the app fetches the cards through Andreas's `glab` login, read-only, and writes a **kanban snapshot** file next to the feature digest. It refreshes at app start and every 15 minutes. The digest points to the files, and the main chat's instructions say how to use them. This ticket has no Settings UI: the settings file is edited by hand or by tests (ticket 03 adds the UI). Spec: `.scratch/main-chat-wider-reads/spec.md`; ADR 0012.

**Blocked by:** 01 (both edit the digest and the main chat's role text; build after it to avoid conflicts).

**Status:** built — the kanban IPC calls (state, add, remove, refresh) first run in a live app in ticket 03's UI scenario

Copied from the spec, word for word:

- [ ] **Kanban settings**: "stored main-side in a JSON file in the app's data folder (like the test-flow and update settings): a list of kanban projects, each `{ url, workspaceId }`, where `url` is the project's web URL (e.g. `https://git.toxicrainstudios.com/junior/kanban-board`), from which the host and the project path are derived. The list starts empty. A project whose workspace no longer exists stays and shows 'workspace removed'." This ticket exposes read, add and remove through main and IPC for ticket 03.
- [x] **glab runner**: "The app runs `glab` (found on PATH; an environment variable, `CC_GLAB_BIN`, overrides it for tests) as a child process with a 60-second timeout per call. Only two call shapes exist, both built in the app's code:"
  - "the token check: `glab api --hostname <host> --method GET personal_access_tokens/self`;"
  - "the card and board queries: `glab api --hostname <host> graphql` with fixed query text from the app's code and variables (project path, page cursor) as fields."
  - "Any query text containing `mutation` is refused before glab runs. No other glab command is ever built."
- [x] **Token scope rule**: "Before each refresh of a host, the app reads the token's scopes. It fetches only when every scope is one of `read_api`, `read_user`, `read_repository`, `read_registry`. Any other scope (e.g. `api`, `write_repository`), or a failed check (OAuth login, no login, unknown host), fetches nothing and records: \"glab's token for <host> can write or can't be checked; log glab in with a personal access token that has only the read_api scope.\""
- [x] **What is fetched per project**: "open cards, plus cards closed in the last 30 days, of every work item type. Per card: title, reference, web URL, state, labels, assignees, milestone, parent (reference and title), linked merge requests (reference, title, state), updated time, description. Board columns come from the project's first board: its lists in board order, each with its label. A card's column is the first board list, in board order, whose label the card carries; else `Open` for an open card and `Closed` for a closed one."
- [x] **Snapshot files**: "live in a `gitlab` folder inside the feature digest's folder, one markdown file per kanban project, named after the host and project path with every non-alphanumeric character turned into `-` (e.g. `git-toxicrainstudios-com-junior-kanban-board.md`). Each file starts with: the project URL, its workspace label, `Fetched: <ISO time>` of the last good fetch, and `Last refresh: ok at <time>` or `Last refresh: failed at <time>: <reason>`. Then cards grouped by column in board order (then Open, Closed), most recently updated first within a column, each card as a heading with its fields as lines and its description below, cut at 4,000 characters with a note saying it was cut. At most 300 cards per file, chosen by most recently updated; when cards are left out, the file says how many. Writes are atomic (temp file, then rename). A failed refresh rewrites only the header's `Last refresh` line and keeps the cards. A project removed from Settings has its file deleted."
- [ ] **Refresh schedule**: "one refresh at app start, then every 15 minutes while the app runs, plus the Settings Refresh button. One refresh runs at a time; a button press during a run waits for that run and does not start a second. Projects are fetched one after another." This ticket exposes the refresh call and each project's status (last fetch time, card count, last error) through main and IPC; ticket 03 adds the button.
- [x] **Digest**: "a `# GitLab kanban` section, one line per kanban project with its workspace label, snapshot file path, card count, fetch time and the last error when there is one. When no project is listed, the GitLab section says so and names Settings, Main chat as where to add one."
- [x] **Main chat instructions** (role text): "name ... the kanban snapshot; when a plan uses the snapshot, name its fetch time; when it is more than 24 hours old or its last refresh failed, say so before planning from it; never offer to create, move, edit or comment on GitLab cards; offer drafted text the user can post themselves instead."
- [x] **No GitLab contents or token in a prompt**: the first prompt and the role text name only where the files are; the token stays in glab's config, outside every main chat root.
- [x] **Tests** (new seam: a kanban refresh with an injected glab runner and clock; plus the digest seam):
  - read_api only fetches; the `api` scope, a failed check and an OAuth login fetch nothing and record the message;
  - query text containing `mutation` is refused before glab runs;
  - pagination;
  - the 300-card cap and its note; the 4,000-character cut;
  - column assignment from the board; the 30-day closed window;
  - a failure keeps the cards and rewrites only `Last refresh`;
  - the 60-second timeout; one refresh at a time; a removed project's file is deleted.
  - Fixtures are glab GraphQL responses shaped from the real junior/kanban-board #49 card "Boss: Void Herald": parent "Void Miniexpansion" #8, label "In Progress", assignee AndreasJ, no merge requests, a 9-item checklist with 5 ticked.
- [x] **Offline rule**: GitLab through glab is the one named exception (ADR 0012); offline, a refresh fails and the last snapshot stays.

Notes (02, 2026-11-28):
- Kanban settings and Refresh schedule stay unticked only for their IPC half: the main-side behaviour is tested (settings, one-at-a-time refresh, start plus 15-minute timer, stop), and the startup refresh ran in the UI suite with no project listed, but no test calls the IPC handlers; ticket 03's UI scenario is the first to.
- Variables go to glab as `-f` raw fields, not `-F`: `-F` reads a value starting with `@` as a file.
- A failed token check (offline, glab missing, OAuth, no login) records exactly the spec's refusal message, so glab's own reason is not shown for it.
