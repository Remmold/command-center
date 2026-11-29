# command-center

One desktop window for every Claude Code workspace on this machine: run sessions side by side, see at a glance which ones need you, and follow the tickets they work on.

Sessions are the real `claude` CLI, driven from the app, not a reimplementation. Windows only for now.

## Views

Six views, switched in the title bar or with **Ctrl+1** … **Ctrl+6** (Dashboard, Work, Board, Context, Processes, 3D). The app opens on the Dashboard. The gear in the title bar, or **Ctrl+,**, opens Settings.

- **Dashboard**: four panels on one screen.
  - **Needs you**: every session waiting on you, longest wait first. A Your turn session shows the steps under its last reply's "TL;DR — your turn" heading. Click one to open it in Work.
  - **Now building**: features with work in progress, with their progress bar, the ticket in progress, the session's status and the last progress note. Click one to see that feature on the Board.
  - **Usage per account**: one row per account profile with how full its rate-limit window is, when it resets, and today's tokens.
  - **Live sessions**: a card per session that is Running, Needs approval or Your turn, plus every observed session that is Live, with its last reply and how long ago it last moved. Click one to open it in Work.
- **Work**: one list of every session across all workspaces, grouped as **Needs you**, **Running**, **Idle** and **In VS Code**, most recent first, beside the open chat. Search filters by title, repo or worktree. **New session** asks which workspace and opens the new chat. A session's title comes from its first prompt; double-click a hosted session's row (or its menu → Rename) to rename it. A row's menu → **Close** stops the session; resume it later from the list menu's **Past sessions…**. The list menu's **Send to sessions…** sends one prompt (typed, or a quick reply in one click) to every ticked session that has a running Claude; Running and Your turn ones start ticked. A session's **Test** tab shows the test flow it last wrote; **Passed — delete** there removes that flow's files once the run passes. A code block in a chat has **Start a session with this** beside Copy code: pick a workspace and its new session opens with the block's text in the message box, not yet sent. **Ctrl+click** a row, its menu → **Open beside**, or **Split** in the chat header shows a second chat beside the first (never more than two). **Ctrl+B** hides or shows the session list (also the button at the top of the list, and the thin strip that stays in its place), and the chat takes the freed width. **Ctrl+Shift+E** shows the IDE panels (file tree, editor, git) and **Ctrl+`** the shells of the open session's workspace, both hidden by default.
- **Board**: one kanban of the tickets from all workspaces, in four side-by-side columns: Backlog, Blocked, In progress, Done. Filter by repo and feature, search, and group into swimlanes by feature or repo (each with its progress bar). Done hides the cards of finished features until you show them. Click a card to read the ticket in a resizable side panel (Esc closes, up/down step through the column) and jump from it to its session. Filters, grouping and the finished toggle are remembered.
- **Context**: per workspace, everything Claude is set up to use there (CLAUDE.md files, memory, skills, agents, commands, MCP servers, plugins, settings and hooks) as context layers, with an editor beside them and a context map. A drift check starts a session that checks those files against the code.
- **Processes**: every background process and terminal across all workspaces, grouped by workspace, running ones first, beside the selected one's output.
- **3D**: the 3D jobs the app's 3D service runs, and a preview of any model.

## Settings

A full-window page with six sections (Esc closes it):

- **Workspaces**: every workspace grouped by repo, with its account profile, the repo icon editor, **Remove**, and **Add workspace**.
- **Accounts**: the account profiles, with **Log in** and **Rename**, and a field to create a new one.
- **Claude Code**: every setting Claude Code reads from its settings files, and its key bindings, as plain controls per layer (account, repo or local), with the value that wins beside each. Changes wait in a save bar.
- **Apps**: start and stop your local apps.
- **Board**: the scan roots, and the repos with tickets that aren't added yet.
- **General**: **Start with Windows**, **Zoom** (starts at 110%, steps of about 20% as in VS Code, kept across restarts and updates), **Restart by itself to update** (off by default: a downloaded update waits for **Restart to update** or the next quit; on, the app restarts to install it once no chat has been busy for 5 minutes), how the chat input sends, and the **Quick replies**: one prompt per line (up to 8), each a one-click button above every chat's message box.

## Needs you

A session waiting on you shows in **Needs you** on the Dashboard and at the top of the Work list. Click one to open it with its input or approval prompt ready, or press **Ctrl+Shift+J** from any view to jump to the next.

Session statuses:

| Status | Meaning |
| --- | --- |
| Running | Claude is working |
| Needs approval | Claude is waiting for you to allow a tool |
| Your turn | Claude finished and waits for your message |
| Idle | No process, or a process that has not had a turn yet |

Needs approval and Your turn count as waiting.

## Updates

A downloaded update shows **Restart to update** in the title bar. While chats are working, a click asks first and offers **Restart when they're done**: the pill then reads **Restart when idle**, and the app restarts by itself once no chat has been busy for 15 seconds. Click the pill again to call it off.

## Tray and notifications

Closing the window hides it to the tray; the app keeps running. Quit from the tray menu. The tray icon and the taskbar button show a badge with the number of waiting sessions (1 to 9, then 9+).

A session that starts waiting raises a Windows notification, unless you are already looking at it. Clicking the notification opens that session.

The tray menu opens the Dashboard, Work or Board directly, and has **Start with Windows** (also in Settings → General). It only works in the installed app; in dev it is greyed out ("installed app only"). When on, the app starts hidden in the tray at login.

## Account profiles

Every workspace uses one account profile, a named Claude login. **Default** is your normal `~/.claude` login. Pick or create a profile in Settings → Workspaces or from the chat header; a change applies to the next session started there.

A new profile shares your setup with Default: `CLAUDE.md`, `settings.json`, skills, plugins, hooks, agents, commands and session history (`projects`), plus files that `settings.json` points to (such as a status line script). Only the login itself is separate.

To log a profile in: in Settings → Accounts (or the profile picker), click **Log in** (it opens a shell as that profile), run `claude`, then `/login`.

The title bar and the Dashboard show usage per profile.

## Repo icons

Each repo group has a repo icon and a display name, shown on session rows, chat headers, the Dashboard, board cards, feature headers and notifications. Click the pencil beside a repo in Settings → Workspaces to pick a built-in icon and accent colour, use an image, or go back to the letter. Worktrees of one repo share the icon and are told apart by a short worktree tag (for example `shard-2`).

## Observed sessions

Claude Code chats running in the VS Code extension in an added workspace show up in the Work list under **In VS Code** as observed sessions. They open in the same chat area, read-only: you can watch the transcript but not type into it. They are listed for 30 minutes after their last activity and show **Live** while active in the last 2 minutes, **Quiet** otherwise.

## Board discovery and ticket lifecycle

The board reads ticket files from each workspace's `.scratch/<feature>/` folders. It also scans a few folders (scan roots, default `C:\projects` and `C:\darkfall64`) for repos that have tickets but are not added yet, and shows one line, "N repos with tickets aren't added · Review". **Review** opens Settings → Board, which lists those repos with **Add workspace**; tick "show worktrees" to list worktrees too. The scan roots are edited there too (the board's settings button leads to it); the scan reruns on opening the board and every 5 minutes.

A ticket's column comes from its `**Status:**` word (`needs-triage`, `needs-info`, `ready-for-agent`, `ready-for-human`, `in-progress`, `blocked`, `resolved`, `wontfix`) and its `**Blocked by:**` line. The full rules, and who sets which word, are in [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md#ticket-lifecycle).

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| Ctrl+1 … Ctrl+6 | Dashboard / Work / Board / Context / Processes / 3D |
| Ctrl+, | Open Settings |
| Ctrl+= (or Ctrl++) / Ctrl+- / Ctrl+0 | Zoom in / out / back to 110%, the whole window, also while typing or in a shell |
| Ctrl+Shift+J | Jump to the next waiting session |
| Ctrl+Shift+A | Approval inbox: every approval, question and plan sessions wait on |
| Ctrl+Shift+M | Show or hide the open chat's Media tab |
| Ctrl+T | New session (asks which workspace) |
| Ctrl+L | Past sessions (asks which workspace) |
| Ctrl+W | Close the session on screen |
| Ctrl+K | Focus the chat input |
| Alt+1 … Alt+9 | Open row 1 … 9 of the Work list |
| Ctrl+click a row | Open it beside the current chat (also row menu → Open beside, or Split in the chat header) |
| Ctrl+B | Hide or show the Work session list |
| Ctrl+Shift+E | Show or hide the IDE panels of the open session's workspace |
| Ctrl+` | Open, show or hide its shells (the key left of 1, on any layout) |
| Ctrl+S | Save the file in the editor |
| Enter / Shift+Enter or Ctrl+J | Send / new line in the chat input (Settings → General → **Use Ctrl Enter To Send** swaps Enter and Ctrl+Enter) |
| ↑ / ↓ in the chat input | Earlier / later prompts of this session (caret at the start / end) |
| Esc in the chat | Stop Claude (a menu or approval prompt closes first) |

Ctrl+1 … Ctrl+6, Ctrl+,, Ctrl+Shift+J, Ctrl+Shift+A and the zoom keys work in every view; the others act only while Work is on screen.

## Prerequisites

- **Node.js 20+** and **pnpm 10**
- **Claude Code CLI** on PATH (`claude` or `claude.cmd`). See https://docs.claude.com/en/docs/claude-code.
- **Windows:** nothing extra. `node-pty` ships prebuilt binaries that load in Electron as-is; Visual Studio Build Tools are only needed to build it from source.

## Commands

```sh
pnpm install
```

| Command | What it does |
| --- | --- |
| `pnpm dev` | Run the app with hot reload |
| `pnpm build` | Build into `out/` |
| `pnpm start` | Run the built app |
| `pnpm test` | Run the test suite (Vitest) |
| `pnpm quick` | Typecheck plus tests: the check to run before committing |
| `pnpm dist` | Build the Windows installer into `release/` (unsigned, per-user, one click) |

## Where your data lives

Everything the app saves is in `%APPDATA%\command-center\`, never in the repo:

| File | Holds |
| --- | --- |
| `projects.json` | The added workspaces |
| `profiles.json` | Account profiles (the profiles' own login folders sit under `profiles\`) |
| `repo-identities.json` | Repo display names and icon choices |
| `repo-icons\` | Images picked as repo icons |
| `board-settings.json` | Board scan roots |
| `update-settings.json` | Whether the app restarts by itself to update |
| `permission-hook.cjs` | The hook that routes tool approvals to the app |

## Layout

```
src/
  main/        Electron main process: sessions, board, profiles, tray, notifications
  preload/     contextBridge surface exposed to the renderer
  renderer/    React + Tailwind UI
  shared/      types and logic shared between main and renderer
```

Terms used in the app are defined in [GLOSSARY.md](GLOSSARY.md); design decisions are in [docs/adr/](docs/adr/).

## License

Personal project, public for transparency. No license attached yet.
