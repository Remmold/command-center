# fake-glab

A stand-in `glab` for tests. It answers the app's only two glab call shapes (the token check and the kanban GraphQL queries) from the recordings in `src/main/kanban/fixtures/`, and makes no network call. Any other command, and any query text containing `mutation`, fails.

Set `CC_GLAB_BIN` to the path of `fake-glab.mjs`; the app then runs it with its own binary and `ELECTRON_RUN_AS_NODE=1`. The UI suite sets it for every test.

| Variable | Meaning |
| --- | --- |
| `CC_GLAB_BIN` | path to `fake-glab.mjs` (read by the app) |
| `FAKE_GLAB_STATE` | JSON file read on every call: `{ "scopes": ["read_api"], "tokenDelayMs": 0 }`, the token's scopes and how long the token check takes to answer (so a test can press Refresh during a run). Without it the token has only `read_api` and every answer comes at once. |
| `FAKE_GLAB_LOG` | file the fake appends one JSON line per call to: `t` and `argv` |
