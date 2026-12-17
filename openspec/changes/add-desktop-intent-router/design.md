# Design

Not yet planned in detail; run `plan-proposal` for this change after `desktop-tape-replayer` ships. The spec delta was moved here from the original combined change. Findings carried forward from its review that the spec does not yet resolve:

- Needle emits low-confidence calls for out-of-scope prompts ("tell me a joke" → `clipboard_set` at 0.11), so "no call means not a desktop request" is not enough; out-of-scope detection needs its own rule.
- Element-action detection conflicts with splitting ("type hello and then click Save"); define detection per clause.
- "Two clauses" scenario expects key `enter` while normalisation maps `enter` → `return`; align.
- Normalisation should check `scroll.direction` and `press.key` against the request (eval: "scroll up 5" → down at 0.56), convert `wait` seconds to ms, and cover `hit`/`send`/`exit`/`kill`/`pause`/`run` as splitter verbs.
- Expand `run-tape` calls inside a compound request during preflight, before any call runs.
- Routed calls with no app: the focused window at preflight is often the dashboard itself; define the implicit app rule.
- Thresholds 0.7/0.5 act on about 35% of requests in the eval; mean confidence of correct answers is 0.58. Calibrate on a held-out set; the eval must be copied into the repo.
- Sidecar: one request at a time, stop and restart on timeout via `packages/shared/src/platform/process.ts`, `CACTUS_TELEMETRY=0`, reset per request; latency must be re-measured through the sidecar.
