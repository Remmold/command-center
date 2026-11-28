**Status:** ready-for-agent

# Main chat reads Claude memory and a GitLab kanban snapshot

## Problem Statement

Andreas asks the main chat to "go over my memory and GitLab kanban and propose sessions to finish my expansion", and it has to refuse. Its path check fences the whole `~/.claude` folder, so the memory every project session wrote (darkfall64's 408 memory files, Darkfall's 174, continuum's 205) is out of reach. It has no way to see GitLab at all. Its plans are written without the project's real state: what each session learned, and which kanban cards are open, in progress or half ticked.

## Solution

The main chat reads two new sources as plain files, still only with Read, Grep and Glob (ADR 0012):

- **Exposed memory**: the main chat's own memory folder, plus the memory folder of every workspace and every started feature's worktree, each under that workspace's account. The set is fixed, with no per-folder switch, and Settings lists it.
- **Kanban snapshot**: the app fetches each **kanban project** listed in Settings through Andreas's own `glab` login, read-only, and writes one file per project next to the feature digest. It refreshes at app start, every 15 minutes, and from a Refresh button.

The digest gets a Memory section and a GitLab section that point to both sources. The main chat's instructions name them, say when the snapshot was fetched, and warn when it is stale. Nothing ever writes to GitLab, and the chat gains no command, network or MCP tool.

## User Stories

1. As Andreas, I want the main chat to read every workspace's Claude memory, so that its plans respect what earlier sessions learned (rules such as root-repo-is-hands-off, states such as deadeye-mr-readiness).
2. As Andreas, I want the main chat to read its own memory folder, so that what it learns about planning with me persists across Resets.
3. As Andreas, I want each started feature's worktree memory folder exposed too, so that memory a feature session writes in its worktree is visible to the planner.
4. As Andreas, I want each memory folder resolved under the workspace's own account (Personal `~/.claude`, Work `~/.claude-work`), so that the Work workspaces' memory (continuum, nordkastell, bumblebook) is found where it really is.
5. As Andreas, I want folders that don't exist skipped silently, so that a workspace with no memory yet causes no error.
6. As Andreas, I want nothing else under `~/.claude` or an account folder readable (credentials, transcripts, settings, other projects' folders such as old scratch and probe projects), so that private data outside the exposed set stays fenced.
7. As Andreas, I want Settings to list every exposed memory folder with its file count, so that I can see exactly what the main chat may read.
8. As Andreas, I want to list GitLab projects in Settings, each tied to a workspace, so that the board for darkfall64 can live in a separate project (junior/kanban-board) from its code.
9. As Andreas, I want the app to fetch the kanban through my glab login, so that the app never stores a GitLab token of its own.
10. As Andreas, I want the app to refuse to fetch when glab's token could write, so that a mistake in my login can never let this feature change GitLab.
11. As Andreas, I want the app to send only fixed read queries, never a mutation, so that read-only holds in the app's own code as well as in the token.
12. As Andreas, I want each card in the snapshot to show its title, reference and link, open or closed state, column, all labels, assignees, milestone, parent card, linked merge requests and its description, so that the main chat sees each card's checklist progress (e.g. Void Herald 5 of 9 ticked) and where it sits in the expansion.
13. As Andreas, I want a card's column named from the project's board, so that "In Progress" in the snapshot means what the board shows.
14. As Andreas, I want open cards plus those closed in the last 30 days, so that the chat sees recent progress without the whole history.
15. As Andreas, I want one snapshot file per project, capped at 300 cards and saying how many were left out, so that a big bug project (riseofagon_java) cannot crowd out the board.
16. As Andreas, I want the snapshot refreshed at app start, every 15 minutes, and on a Refresh button, so that the chat plans from a recent board.
17. As Andreas, I want the last good snapshot kept when a refresh fails (offline, glab missing, not logged in, write-scoped token, timeout), with the failure and its time written in the file and in Settings, so that offline the chat still has data and knows how old it is.
18. As Andreas, I want Settings to show each project's last fetch time, card count and last error, so that I can see the snapshot is working without asking the chat.
19. As Andreas, I want the digest to list the memory folders and the snapshot files, so that the main chat finds both from the one file it reads first.
20. As Andreas, I want the main chat to name the snapshot's fetch time when it plans from the kanban, and warn when it is over 24 hours old or the last refresh failed, so that I never mistake a stale board for the live one.
21. As Andreas, I want the main chat never to offer to move, create, edit or comment on cards, so that nothing is published without my explicit approval; it can draft text for me to post myself.
22. As Andreas, I want the chat's refusal text to name the new sources, so that when a read is denied it knows what it may read.
23. As Andreas, I want a kanban project with no workspace (its workspace removed) kept in the list but marked, so that removing a workspace does not silently drop a board.
24. As Andreas, I want no GitLab contents or token ever in a prompt, so that the board reaches Claude only when the chat chooses to read the file.

## Implementation Decisions

- **Exposed memory set.** For each workspace the New feature dialog lists, and for each started feature's worktree, the folder is `<that workspace's account config folder>/projects/<sanitized folder path>/memory`, using the existing transcripts-folder naming (every non-alphanumeric character becomes `-`). A feature's worktree uses the account of the workspace the feature was started in. The main chat's own folder is `<main chat's account config folder>/projects/<sanitized main-chat folder>/memory`. Folders that don't exist are left out. Real data on 2026-11-28: 11 folders hold memory (darkfall64 408 files, continuum 205, Darkfall 174, FantasySurvival 39, darkfall-companion 16, command-center 10, Agon-survivors 8, nordkastell 3, bumblebook 3, remmold-com 3, main chat 0); no feature worktree has a memory folder yet. continuum, nordkastell and bumblebook are on the Work account (`~/.claude-work`).
- **Path check.** The memory folders join the main chat's roots, gathered fresh per launch and per permission request like the others. They lie strictly inside fenced folders (`~/.claude`, account config folders), and the existing fence rule already lets a root strictly inside a fence through while everything else in the fence stays refused; that rule is unchanged. No memory folder (no root inside a fenced folder, the digest folder included) is passed as an added directory: the CLI would follow a junction planted there into the rest of the fence, so every read there comes to the app's check, which resolves links.
- **Refusal text** becomes: "The main chat reads only the feature digest and its folder, the workspaces, the feature worktrees, the test flows and the exposed memory folders."
- **Kanban settings**, stored main-side in a JSON file in the app's data folder (like the test-flow and update settings): a list of kanban projects, each `{ url, workspaceId }`, where `url` is the project's web URL (e.g. `https://git.toxicrainstudios.com/junior/kanban-board`), from which the host and the project path are derived. The list starts empty. A project whose workspace no longer exists stays and shows "workspace removed".
- **glab runner.** The app runs `glab` (found on PATH; an environment variable, `CC_GLAB_BIN`, overrides it for tests) as a child process with a 60-second timeout per call. Only two call shapes exist, both built in the app's code:
  - the token check: `glab api --hostname <host> --method GET personal_access_tokens/self`;
  - the card and board queries: `glab api --hostname <host> graphql` with fixed query text from the app's code and variables (project path, page cursor) as fields.
  Any query text containing `mutation` is refused before glab runs. No other glab command is ever built.
- **Token scope rule.** Before each refresh of a host, the app reads the token's scopes. It fetches only when every scope is one of `read_api`, `read_user`, `read_repository`, `read_registry`. Any other scope (e.g. `api`, `write_repository`), or a failed check (OAuth login, no login, unknown host), fetches nothing and records: "glab's token for <host> can write or can't be checked; log glab in with a personal access token that has only the read_api scope."
- **What is fetched per project**: open cards, plus cards closed in the last 30 days, of every work item type. Per card: title, reference, web URL, state, labels, assignees, milestone, parent (reference and title), linked merge requests (reference, title, state), updated time, description. Board columns come from the project's first board: its lists in board order, each with its label. A card's column is the first board list, in board order, whose label the card carries; else `Open` for an open card and `Closed` for a closed one.
- **Snapshot files** live in a `gitlab` folder inside the feature digest's folder, one markdown file per kanban project, named after the host and project path with every non-alphanumeric character turned into `-` (e.g. `git-toxicrainstudios-com-junior-kanban-board.md`). Each file starts with: the project URL, its workspace label, `Fetched: <ISO time>` of the last good fetch, and `Last refresh: ok at <time>` or `Last refresh: failed at <time>: <reason>`. Then cards grouped by column in board order (then Open, Closed), most recently updated first within a column, each card as a heading with its fields as lines and its description below, cut at 4,000 characters with a note saying it was cut. At most 300 cards per file, chosen by most recently updated; when cards are left out, the file says how many. Writes are atomic (temp file, then rename). A failed refresh rewrites only the header's `Last refresh` line and keeps the cards. A project removed from Settings has its file deleted.
- **Refresh schedule**: one refresh at app start, then every 15 minutes while the app runs, plus the Settings Refresh button. One refresh runs at a time; a button press during a run waits for that run and does not start a second. Projects are fetched one after another.
- **Digest**: a `# Memory` section, one line per exposed folder with its path and file count, and a `# GitLab kanban` section, one line per kanban project with its workspace label, snapshot file path, card count, fetch time and the last error when there is one. When no project is listed, the GitLab section says so and names Settings, Main chat as where to add one.
- **Main chat instructions** (role text): name the exposed memory folders ("read MEMORY.md first, then the files it links") and the kanban snapshot; when a plan uses the snapshot, name its fetch time; when it is more than 24 hours old or its last refresh failed, say so before planning from it; never offer to create, move, edit or comment on GitLab cards; offer drafted text the user can post themselves instead.
- **Settings, Main chat section** (beside the existing main chat account choice): the exposed memory folders, each path with its file count; the kanban project list with add (URL plus a workspace choice) and remove; per project its last fetch time, card count and last error; a Refresh button; a one-line note that the app reads GitLab only through glab, read-only, and how to log in (`glab auth login --hostname <host>` with a read_api personal access token).
- **Offline rule**: GitLab through glab is the one named exception (ADR 0012). Offline, a refresh fails and the last snapshot stays.

## Testing Decisions

Good tests drive the behaviour through the public seam and assert what Andreas or the main chat would see (a file's text, a reply, a Settings row), never internals.

Seams, highest first:

1. **Kanban refresh with an injected glab runner** (new seam, unit): given settings, a clock and a fake runner that returns recorded glab JSON, a refresh writes the snapshot files and returns the per-project status. It covers the scope rule (read_api only fetches; `api` scope, a failed check and OAuth fetch nothing), the `mutation` refusal, pagination, the 300-card cap and its note, the 4,000-character cut, column assignment from the board, the 30-day closed window, failure keeping the cards and rewriting only `Last refresh`, the 60-second timeout, and one-at-a-time. Fixtures are glab GraphQL responses shaped from the real junior/kanban-board #49 card (parent Void Miniexpansion #8, label In Progress, checklist description).
2. **Main chat scope and reply** (existing seam: the main chat tests): memory folders become roots; a read inside an exposed memory folder is allowed; a read of `~/.claude/.credentials.json`, another project's folder or a transcript beside the memory folder is refused; Work-account folders resolve under `~/.claude-work`.
3. **Digest rendering** (existing seam: the digest tests): the Memory and GitLab kanban sections, including the empty and failed states.
4. **UI suite** (existing harness, fake glab next to fake claude): one scenario for the Settings Main chat section: it lists the exposed memory folders, adds a kanban project, Refresh shows its card count and fetch time, and a write-scoped fake token shows the refusal. Budget: 19 of 20 scenarios today (`pnpm e2e:count`), so this takes the last slot unless it folds into an existing settings scenario. Real Claude: at most 5 Haiku one-liners in the final check, per the token budget.

## Out of Scope

- Any write to GitLab: creating, editing, moving or commenting on cards.
- The main chat running commands, editing files or getting a network or MCP tool.
- Per-folder memory switches (the set is fixed).
- Card comments in the snapshot.
- Sending memory or board contents to any service other than Claude, and Claude only when the chat reads a file.
- Installing glab or logging it in; Andreas does that once.
- The Start servers button that fails with no preview config (diagnosed separately; not this feature).

## Further Notes

- Andreas sets up once: `winget install GLab.GLab`, then `glab auth login --hostname git.toxicrainstudios.com` with a personal access token that has only `read_api`.
- The token stays in glab's own config, outside every main chat root.
