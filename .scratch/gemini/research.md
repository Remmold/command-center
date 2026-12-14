# Gemini: feasibility facts (checked 2026-12-14, agy 1.5.30)

- Gemini CLI no longer serves personal accounts; use Antigravity CLI `agy` (`%LOCALAPPDATA%\agy\bin\agy.exe`, not on this shell's PATH). Signed in with Google OAuth.
- `agy acp` is an Agent Client Protocol (JSON-RPC over stdio) server: initialize, session/new, session/prompt, session/update, session/load. It sends `session/request_permission` (Allow/Deny) for shell commands; a write inside the cwd ran without asking. Probe: `acp-turn.mjs`, log `acp-turn.jsonl`.
- `agy -p` stream-json cannot approve tools interactively; ACP can.
- `agy usage --json`: `command.data.groups[].buckets[]` with `window` (`5h`|`weekly`), `remaining_fraction`, `reset_time`. Sample: `usage-reply.json`.
- Quota groups: "Gemini Models" and "Claude and GPT models" (Claude Opus 5.5, Sonnet 5.5). `agy models` lists ids.
- Relocating agy's config dir (several Google accounts) is not documented.

# Decisions (grill)

1. Full chat view, not a terminal tab.
2. Each project has a default provider; New session uses it, the other stays pickable.
3. Usage view shows every group agy reports.
4. First version: core chat (streaming, tool rows, approval cards, stop, model and mode picker, resume after restart). No context view, subagent view or slash menu.
5. All agy models, including Claude Opus/Sonnet 5.5 served by Google.
6. Spec and tickets are written by Claude; Andreas builds the tickets with agy (Gemini 4 Neon) in a terminal.
