Base commit: 61ac8ab67aa9c6e8d3f635d1470507d54c182174
Branch: feat/main-chat-wider-reads (local, no push)

- 01 built: main chat reads the exposed memory (roots, digest Memory section, role line, refusal text, Settings list); Settings list awaits a look — 4a63795
- 02 built: app writes a read-only kanban snapshot through glab (settings, scope rule, snapshot files, 15-minute refresh, digest section, role lines, IPC); IPC first runs live in 03 — b0462f6
- 01 resolved: Settings, Main chat memory list seen in 03's UI scenario — f0cb9cd
- 02 resolved: kanban IPC (state, add, remove, refresh) driven from 03's UI scenario — f0cb9cd
- 03 resolved: Settings kanban list with add, remove, Refresh and status; glab failures named by reason; fake glab; UI scenario 20 of 20 — f0cb9cd
