# The app snapshots the kanban through glab; the main chat only reads it

The main chat plans from Andreas's GitLab kanban and from Claude memory, but it gains no command, network or MCP tool. The app fetches the listed kanban projects through Andreas's own `glab` login and writes a kanban snapshot, one file per project, next to the feature digest. The chat reads those files and the exposed memory folders with Read, Grep and Glob, and the app's path check opens to exactly those folders. This keeps ADR 0008's rule that the main chat is read-only by construction, and ADR 0010's Read/Grep/Glob-only tools.

Read-only is enforced twice. The app sends only fixed GraphQL query text from its own code and refuses any text containing `mutation`. Before every refresh it reads the token's scopes, and it fetches nothing when the token could write. GitLab then rejects writes from a read-scoped token by itself. The token stays in glab's config; the app never stores it or puts it in the digest or a prompt.

This is a named exception to the offline rule (Claude is the app's only connection): GitLab is reached only through glab, and offline the last snapshot stays, marked with when it was fetched and why the last refresh failed.

## Considered Options

- **The GitLab MCP in the main chat, read tools only**: always current, but it is the second channel ADRs 0008 to 0010 rejected, the server also offers write tools that only an allow-list keeps out, and it needs a permission at chat time.
- **A headless Claude job that fetches through the MCP**: no new login, but every refresh costs tokens and the snapshot is model-written, so it can drift from the board.
- **The app calls the GitLab API with its own stored token**: no CLI to install, but the app would hold a secret (it holds none today).
- **REST GET calls only**: "never writes" holds in the app alone, but REST can't return a card's parent and needs one call per card for merge requests.
- **Copy each MEMORY.md into the digest folder**: no path-check change, but the chat would see only the index lines, and the copies go stale.
