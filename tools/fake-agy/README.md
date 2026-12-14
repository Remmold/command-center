# fake-agy

A stand-in `agy` for tests. It speaks the Agent Client Protocol (JSON-RPC 2.0 over stdio) for `agy acp`, replays scripted conversations, logs what it receives, and answers `usage --json` and `login --status`. It costs no tokens and needs no login.

Every line it writes is cloned from recordings of the real Antigravity CLI (`agy` 1.5.30) in `src/main/agy/fixtures/`: `initialize-reply.json`, `session-new-reply.json`, `turn-text.jsonl`, `turn-command-allowed.jsonl`, `turn-command-denied.jsonl`, `turn-cancelled.jsonl`, `turn-write-file.jsonl`, `session-resume.jsonl`, `control-replies.jsonl`, `error-bad-model.json`, `usage-reply.json`, and `login-status-reply.json` (temp paths replaced with `C:\work\demo`, session ids replaced, email replaced with `someone@example.com`). The one synthetic wording is the signed-out stderr message (`Not signed in.`), since recording did not sign out the real account.

## Running it in the app and tests

Set `CC_AGY_BIN` to the path of `fake-agy.mjs`. Normal use never sets it.

| Variable | Meaning |
| --- | --- |
| `CC_AGY_BIN` | path to `fake-agy.mjs` (read by the app) |
| `FAKE_AGY_SCRIPT` | path to a script JSON; without it every prompt gets `"Hello from the fake agy."` |
| `FAKE_AGY_LOG` | file the fake appends JSON lines to |
| `FAKE_AGY_SIGNED_OUT` | set to `"1"` to simulate a signed-out CLI (`login --status` and `usage --json` exit 1; `session/new` and `session/resume` return a JSON-RPC error) |
| `FAKE_AGY_LOGIN_FAIL` | error string to make `agy login` print to stderr and exit 1 |

## Subcommands

- `acp`: runs the JSON-RPC 2.0 stdio ACP server (`initialize`, `session/new`, `session/resume`, `session/prompt`, `session/cancel`, `session/set_config_option`, `session/set_mode`, `session/set_model`).
- `usage --json`: prints `usage-reply.json` (or `script.usage`, string or object; exits 1 when signed out or when `script.usageError` is set).
- `login --status`: prints `Signed in as someone@example.com (Google OAuth).` and exits 0 (exits 1 when signed out).
- `login`: exits 0 (optionally after `script.loginDelayMs`), or exits 1 with stderr when `script.loginError` or `FAKE_AGY_LOGIN_FAIL` is set.

## Log

One JSON object per line, each with `t` (ISO time) and `kind`:
- `argv`: `argv` and `cwd`. One per process start.
- `received`: `line` (parsed stdin JSON-RPC message) or `raw` (non-JSON line).
- `sent`: `line`, each server-initiated `session/request_permission` request.

## Scripts

```json
{
  "turns": [
    {
      "match": "echo hi",
      "flags": "i",
      "repeat": false,
      "deltaDelayMs": 0,
      "events": [
        { "type": "thought", "text": "Running the command." },
        {
          "type": "tool_call",
          "name": "run_command",
          "args": { "CommandLine": "echo hi", "WaitMsBeforeAsync": 5000, "toolSummary": "Echo hi" },
          "title": "echo hi",
          "output": "Command exited with code 0.\n\nCommand output:\nhi\r\n",
          "exitCode": 0,
          "onDeny": [{ "type": "text", "text": "Okay, I won't." }]
        },
        { "type": "text", "text": "Done." }
      ]
    }
  ]
}
```

- Each `session/prompt` plays the first turn whose `match` regex (with `flags`) matches the joined text blocks and has not been played yet; `repeat: true` lets a turn play again. Without a match it plays `defaultReply` (`"Hello from the fake agy."`).
- `{cwd}` and `{sep}` in any string become the fake's working directory and path separator.
- Events (all take an optional `delayMs` before them):
  - `thought`: streams `agent_thought_chunk` updates (3-word chunks or `deltas`, `deltaDelayMs` between them).
  - `text`: streams `agent_message_chunk` updates (3-word chunks or `deltas`, `deltaDelayMs` between them).
  - `tool_call`: emits `tool_call` (`in_progress`), asks `session/request_permission` by default for `run_command` (unless `approval: false` or `--dangerously-skip-permissions`) and not for file tools (unless `approval: true`). Allow emits `tool_call_update` (`completed`) with `output`/`exitCode` or a `diff` (`{ path, oldText?, newText }`). Deny emits `tool_call_update` (`failed`), runs `onDeny` if given, and ends the turn (unless `continueOnDeny: true`). Optional `runMs` pauses before completion and is cancellable.
  - `wait`: pauses `ms` (cancellable by `session/cancel`).
  - `error`: answers `session/prompt` with a JSON-RPC error (`code`, `message`).
  - `raw`: writes `line` directly.
- Top-level script options: `sessionId`, `defaultReply`, `signedOut`, `signedOutError`, `newSessionError`, `failResume`, `failResumeIds`, `usage`, `usageError`, `loginError`, `loginDelayMs`.

Ready scripts: `scripts/basic.json` and `scripts/approval.json`.
