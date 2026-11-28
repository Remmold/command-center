# 01: The main chat reads the exposed memory

**What to build:** the main chat can read the **exposed memory**, a fixed set of Claude memory folders, with its existing Read, Grep and Glob tools: its own folder, plus the memory folder of every workspace and every started feature's worktree. Each folder is found under that workspace's account. The digest lists the folders, the chat's instructions name them, and Settings, Main chat lists them. Nothing else under `~/.claude` or an account's config folder becomes readable. Spec: `.scratch/main-chat-wider-reads/spec.md`; ADR 0012.

**Blocked by:** None (can start immediately).

**Status:** built — Settings, Main chat: a person must look that the exposed memory folders show with their file counts

- [x] **Exposed memory set** (spec, word for word): "For each workspace the New feature dialog lists, and for each started feature's worktree, the folder is `<that workspace's account config folder>/projects/<sanitized folder path>/memory`, using the existing transcripts-folder naming (every non-alphanumeric character becomes `-`). A feature's worktree uses the account of the workspace the feature was started in. The main chat's own folder is `<main chat's account config folder>/projects/<sanitized main-chat folder>/memory`. Folders that don't exist are left out."
- [x] **Path check:** the memory folders join the main chat's roots, gathered fresh per launch and per permission request like the others. Each memory folder is passed as an added directory when it exists. The existing fence rule is unchanged: a root strictly inside a fence is let through, and everything else in the fence stays refused.
- [x] **Refusal text** is exactly: "The main chat reads only the feature digest and its folder, the workspaces, the feature worktrees, the test flows and the exposed memory folders."
- [x] **Digest:** a `# Memory` section with one line per exposed folder, giving its path and file count.
- [x] **Instructions:** the role text names the exposed memory folders: "read MEMORY.md first, then the files it links".
- [ ] **Settings, Main chat section** (beside the existing main chat account choice): lists the exposed memory folders, each path with its file count. (Built; not yet seen in the running app, so unticked until a person looks.)
- [x] **Tests** (main chat scope/reply seam, digest seam):
  - a read inside an exposed memory folder is allowed;
  - a read of `~/.claude/.credentials.json` is refused, and so is a read of another project's folder or of a transcript beside the memory folder;
  - a Work-account workspace's folder resolves under `~/.claude-work`;
  - a missing folder is left out;
  - the digest's Memory section renders.
- [x] **Real-data check:** on Andreas's data the set matches the spec's dry run: 11 folders hold memory (darkfall64 408 files, continuum 205, Darkfall 174, FantasySurvival 39, darkfall-companion 16, command-center 10, Agon-survivors 8, nordkastell 3, bumblebook 3, remmold-com 3, main chat 0). The counts may have grown since 2026-11-28; an empty set is a finding to report.
