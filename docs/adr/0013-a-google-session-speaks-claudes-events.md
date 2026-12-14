# A Google session is translated into Claude's events in the main process

A Google session runs `agy acp` (Agent Client Protocol), one process per chat like a Claude session (ADR 0004). The main process translates it: its updates become the events the Claude CLI sends, its permission requests become approvals, and the control requests the chat makes (model, permission mode, interrupt) become ACP calls. The renderer keeps one chat view and one transcript format.

This makes Google a second connection the app depends on, next to Claude. A Claude session still works with Google unreachable, and the other way round.

## Considered Options

- **A terminal running agy's own screen**: far less work, but no chat view, approval inbox or session status.
- **`agy -p` with stream-json**: it cannot ask the app to approve a tool.
- **A provider-neutral event model for both**: cleaner, but rewrites a working Claude chat to add a second provider.

## Consequences

Claude's event shapes are now the app's chat protocol. A change in the CLI's events has two producers to keep in step, and what only one provider can do (context view, subagent view, slash menu are Claude's) has to be hidden for the other.
