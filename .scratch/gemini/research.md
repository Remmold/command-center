# Gemini: feasibility facts (checked 2026-12-14, agy 1.5.30)

- Gemini CLI no longer serves personal accounts; use Antigravity CLI `agy` (`%LOCALAPPDATA%\agy\bin\agy.exe`, not on this shell's PATH). Signed in with Google OAuth.
- `agy acp` is an Agent Client Protocol (JSON-RPC over stdio) server: initialize, session/new, session/prompt, session/update, session/load. It sends `session/request_permission` (Allow/Deny) for shell commands; a write inside the cwd ran without asking. Probe: `acp-turn.mjs`, log `acp-turn.jsonl`.
- `agy -p` stream-json cannot approve tools interactively; ACP can.
- `agy usage --json`: `command.data.groups[].buckets[]` with `window` (`5h`|`weekly`), `remaining_fraction`, `reset_time`. Sample: `usage-reply.json`.
- Quota groups: "Gemini Models" and "Claude and GPT models" (Claude Opus 5.5, Sonnet 5.5). `agy models` lists ids.
- Relocating agy's config dir (several Google accounts) is not documented.
- **System prompt append (verified 2026-12-14, agy 1.5.30):** Pass `_meta.antigravity.systemPrompt.append` (a string) in `session/new` params — and it also works in `session/resume` params. Proved with `"End every reply with the word PINEAPPLE"`: `session/new` followed by `"Say hello in two words."` replied `"Hello there! PINEAPPLE"`, and `session/resume` with the same `_meta` followed by `"Reply \"resumed\"."` replied `"resumed PINEAPPLE"`.
- **Why `write_file` ran without asking in `default` mode (verified 2026-12-14, agy 1.5.30):**
  - `agy`'s default `toolPermission` policy (`request-review`) allows `write_file` / `edit_file` without prompting (`agy -p` with default settings or `--settings '{"toolPermission":"request-review"}'` both run `write_file` with no denial). Only `toolPermission: "strict"` or an explicit `permissions.ask: ["write_file(*)"]` rule (bare `"write_file"` does not match) requires approval for writes — proved in `-p` mode, where both auto-denied `write_file` with `"a tool required the \"write_file\" permission that headless mode cannot prompt for"`.
  - In `agy acp`, none of the four ACP modes (`default`, `accept-edits`, `auto`, `plan`) makes `write_file` or `edit_file` ask, nor does `clientCapabilities.fs.writeTextFile: true`.
  - Although top-level `agy --settings <json> acp` parses and validates keys (`toolPermission`, `agentMode`, `permissions`, `model`, `allowNonWorkspaceAccess`), the `acp` subcommand does **not** apply `--settings` overrides: `--settings '{"toolPermission":"strict"}'`, `--settings '{"permissions":{"ask":["write_file(*)"]}}'`, and `--settings '{"permissions":{"deny":["write_file(*)"]}}'` all still ran `write_file` without asking or denying; `--settings '{"toolPermission":"always-proceed"}'` still asked for `run_command` (only `agy acp --dangerously-skip-permissions` skipped it); and `--settings '{"agentMode":"plan"}'` / `'{"model":"gemini-4-carbon-low"}'` left `session/new` at `default` / `gemini-4-neon-high`. Project-local `.gemini/settings.json`, `.antigravity/settings.json`, and `.gemini/antigravity-cli/settings.json` in `cwd` had no effect on `agy acp` either.
  - Result: the app cannot force `agy acp` to ask on writes per-session without modifying `~/.gemini/antigravity-cli/settings.json` (which we must not do). `agy` decides what needs approval, and any `session/request_permission` it sends goes through the approval broker.
- **ACP control & cancel shapes (recorded in `src/main/agy/fixtures/`):**
  - `session/set_config_option` (`configId`: `"model"` | `"thought_level"` | `"mode"`, `value`) replies `{ configOptions }` and emits `config_option_update` (switching model updates the `thought_level` options, e.g. `gemini-4-carbon` drops `xhigh`). `session/set_mode` (`modeId`) replies `{}` and emits `current_mode_update` + `config_option_update`. `session/set_model` (`modelId`) replies `{}` and emits `config_option_update`. Unknown model returns JSON-RPC error `-32602` (`"Unknown model ID: ..."`).
  - `session/resume` returns the same shape as `session/new` without replaying past messages; an unknown session id returns JSON-RPC error `-32603` (`"Failed to read session ...; retry, or load it with session/load"`).
  - `session/cancel` (notification, no `id`) resolves the in-flight `session/prompt` with `{ stopReason: "cancelled", usage }`; if a permission request was pending, agy emits `tool_call_update` (`in_progress` then `failed` with empty output) before resolving `session/prompt` with `stopReason: "cancelled"`.
  - `agy login --status` prints `Signed in as <email> (Google OAuth).` and exits 0 when signed in (exits 1 when signed out).

# Decisions (grill)

1. Full chat view, not a terminal tab.
2. Each project has a default provider; New session uses it, the other stays pickable.
3. Usage view shows every group agy reports.
4. First version: core chat (streaming, tool rows, approval cards, stop, model and mode picker, resume after restart). No context view, subagent view or slash menu.
5. All agy models, including Claude Opus/Sonnet 5.5 served by Google.
6. Spec and tickets are written by Claude; Andreas builds the tickets with agy (Gemini 4 Neon) in a terminal.
