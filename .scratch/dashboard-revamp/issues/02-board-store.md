# 02 Board store in main

**Status:** ready-for-agent
Blocked by: 01

## What to build

- A main-process board store (e.g. `src/main/board/`) that watches hosted sessions' assistant events (the same feed `sessionStatusTracker` gets, wired in `src/main/ipc.ts` near the tracker wiring) and applies every work-status block in a finished assistant message.
- Streams keyed by name (trimmed, case-insensitive). A block replaces the stream's fields and its ask list (full snapshot). Each stream records its fields, `updatedAt`, `updatedBy` (paneId, Claude session id, cwd, repo name), and each ask's `firstSeenAt` (kept when the same ask text reappears).
- A change log: an entry when a stream is created, its state changes or its `now` changes (time, stream, old → new). Keep the current local day and yesterday only.
- Expiry: a `done` stream drops off 24 h after it became done; a stream not updated for 24 h is reported `stale` (not removed). Pure functions, unit-tested with injected time.
- Persist to a JSON file in userData; tolerant of a missing or corrupt file (start empty, never crash at boot). Debounced, change-only writes.
- IPC `board:list` + `board:changed`, following `sessionStatus:list/changed` (`src/shared/ipc-channels.ts`, preload, `window.api` types). Types in `src/shared/` for the renderer.

## Acceptance

- Unit tests: snapshot replace, ask firstSeen kept, case-insensitive key, change-log entries, expiry/stale, corrupt-file load.
- `pnpm quick` green; the app boots with no board file and with a corrupt one.
