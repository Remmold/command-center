# Ship-gate fixes (round 1)

- Done: A (no root inside a fenced folder is an added directory, digest folder included; real junction test), B (stored URL is https://host/path), C (unlisted files swept again when a run ends), D (one project's failure no longer ends the run), E (accounts read once per call; memory counts cached 60 s), F (glab login folders fenced: GLAB_CONFIG_DIR, ~/.config/glab-cli, %LOCALAPPDATA%\glab-cli), G (GLAB_CHECK_UPDATE=false in glab's environment), H (gone-workspace fallback; kanban add refuses an unknown workspace, check moved into the kanban settings), I (CLAUDE.md and fake-claude README).
- Gate: pnpm build and pnpm quick green (2348 passed, 2 skipped). pnpm e2e: 20 passed in 3.4 m (213 s wall with the build); CPU 39% at start, 79% at end; the previous run was 3.0 m at 56-76%.
- Real-Claude check: skipped, no real-check script in the repo.
- Next: none.
- Open reds: none.
