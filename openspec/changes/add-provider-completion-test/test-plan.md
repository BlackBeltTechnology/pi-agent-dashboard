# Test Plan — add-provider-completion-test

Stage: design   Generated: 2026-12-10

No clarifications open: every Triple fills from the spec deltas and the design's numbers (15 s limits, 10 s cooldown,
2 concurrent, 6 manual/row/min, 50 s client bound, 500-char error cap). Stream calls are faked at the runtime
boundary in L1; L3 uses the existing OpenAI-compatible `tests/e2e/team/fake-llm.ts` as a custom endpoint.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | connection-test: answers without a call (ambient) | decision-table | L1 | automated | Environment row `google` with `ambient: true`, no `envVar` | `runCompletionTest({source:"auth",id:"google"})` | `{ok:false,outcome:"not-testable"}`; fake stream fn call count 0 |
| E2 | answers without a call (variable unset) | decision-table | L1 | automated | `anthropic` OAuth in auth.json; `anthropic-api` row `envVar:"ANTHROPIC_API_KEY"`; var absent from `process.env` | test `anthropic-api` | `outcome:"not-testable"`, reason names the variable; stream fn never called (OAuth credential never used) |
| E3 | env rows tested with a test-only key | EP | L1 | automated | `openai` env row, `process.env.OPENAI_API_KEY="sk-env-1"` | test `openai` | stream fn receives `apiKey:"sk-env-1"`; afterwards `registry.getAvailable()` lists no `openai` model and auth.json has no `openai` entry |
| E4 | id collision | decision-table | L1 | automated | `providers.json` entry `openai` + built-in `openai` | test `{source:"custom",id:"openai"}` and `{source:"auth",id:"openai"}` | both `outcome:"not-usable"` with collision reason; 0 stream calls |
| E5 | header-authenticated custom endpoint | EP | L1 | automated | custom `acme` with `block.headers:{"X-Team":"s3"}` | test `acme` | `outcome:"not-usable"`, reason mentions headers; 0 calls |
| E6 | egress allowlist | decision-table | L1 | automated | rows: `amazon-bedrock` (api `bedrock-converse-stream`); `openai-codex` with override baseUrl; `openai-codex` at default host; custom `local` api `openai-completions` | test each | bedrock → `not-testable`, 0 calls; overridden codex → `not-testable`, 0 calls; default codex → 1 call with `transport:"sse"`; custom → 1 call whose options carry the guarded `fetch` |
| E7 | key-file credential | EP | L1 | automated | auth.json `vertex: {type:"api_key", env:{…}}` (no `key`) | test `vertex` | `outcome:"not-testable"`; 0 calls |
| E8 | completed stream passes | state-transition | L1 | automated | fake stream emits `done` with `stopReason:"length"` and no text | test a routable row | `{ok:true,outcome:"ok"}` with `model` and `latencyMs` |
| E9 | model selection | decision-table | L1 | automated | (a) `@fast`→`anthropic/claude-haiku-4-5`; (b) no role, models cost 3/1/2; (c) custom list `text-embedding-3-small`,`llama3.2:3b` both cost 0; (d) explicit `gpt-5` usable | test without/with `model` | (a) `claude-haiku-4-5`; (b) cost-1 model; (c) `llama3.2:3b`; (d) `gpt-5` |
| E10 | explicit model the row cannot use | EP | L1 | automated | `openai` row; body `model:"claude-opus-4-1"` | `POST /api/provider-auth/test` | HTTP 400; 0 stream calls |
| E11 | bounded: join | state-transition | L1 | automated | slow fake stream (resolves on demand) | two requests same row, no model, 100 ms apart | 1 stream call; both answers deep-equal |
| E12 | bounded: other model, queue, busy | state-transition | L1 | automated | running test of `local-llm` on `llama3.2:3b` | request `qwen2.5-coder:7b`, then `mistral:7b` | qwen runs after llama (2nd call has model qwen); mistral answers `{ok:false,outcome:"busy"}` with 0 extra calls |
| E13 | bounded: cooldown | BVA | L1 | automated | last manual test of row+model ended at t | repeat at t+3 s; repeat at t+10.1 s; other model at t+2 s | t+3 s → `cached:true`, 0 calls; t+10.1 s → 1 call; other model → 1 call |
| E14 | bounded: rate and concurrency | BVA | L1 | automated | 7 distinct models of one row in 60 s; 3 rows tested at once | send requests | 7th → `busy`, no call; at most 2 stream calls in flight at once (3rd starts after one ends) |
| E15 | automatic test never refused | state-transition | L1 | automated | manual test running + one manual queued for row R | `scheduleCompletionTest(R)` | automatic test runs after the running one; queued manual answers `busy`; no answer of the automatic test is `busy` |
| E16 | supersede by seq | state-transition | L1 | automated | test of `openai` running with key A (slow) | save key B; let both finish | a second call uses key B; cache holds B's result; A's result never stored |
| E17 | testing mark clears | state-transition | L1 | automated | scheduled tests ending `busy`, `pending`, thrown error | each ends | `testing` set contains none of the targets |
| E18 | removal and copy invalidation | decision-table | L1 | automated | cached results for `openai`, copy `openai-team` (copyOf `openai`) | remove `openai` key; separately save `openai` override | both cases: `openai-team` result dropped; removal also drops `openai` |
| E19 | results cached per row; pending not cached | EP | L1 | automated | `pending` answer; then `ok` answer | read cache | no entry after `pending`; entry `{ok,outcome,provider,model,latencyMs,testedAt}` after `ok` |
| E20 | reply text never kept; log line | EP | L1 | automated | fake stream text "OK-SECRET-REPLY"; key `sk-live-123` | test | answer, cache and captured log contain neither string; one log line matches `[provider-test] source=auth id=… model=… outcome=ok ms=` |
| E21 | restart forgets | EP | L1 | automated | cached result; module state reset (fresh import) | read status | row has no `completion` |
| E22 | picker data | decision-table | L1 | automated | `local-llm` custom with 3 chat models; ambient row | `GET /api/provider-auth/test-models?source=custom&id=local-llm`; same for ambient | `{auto:{model:"llama3.2:3b",why:<text>},models:[3 ids]}`; ambient → `{auto:null,models:[]}` |
| E23 | status fields additive | EP | L1 | automated | `openai` tested; custom `local` tested | `GET /api/provider-auth/status`, `GET /api/providers` | status row has `completion`; providers payload has `completion`/`testing` maps; probe `health` map byte-equal to before |
| E24 | custom save keeps credential-row results | EP | L1 | automated | `anthropic` cached result | `PATCH /api/providers/local` and `PUT /api/providers` | `anthropic` row still carries `completion` |
| E25 | route posture | EP | L1 | automated | route-tier list | read `route-tiers.ts` entries | `POST /api/provider-auth/test` and `GET /api/provider-auth/test-models` listed `operate` |
| E26 | not a connected row; body URL ignored | EP | L1 | automated | custom entry with empty key; request with `baseUrl:"http://attacker.test"` | `POST /api/provider-auth/test` | empty-key entry → 404; attacker fake server receives 0 requests |
| E27 | private stream function | EP | L1 | automated | plugin opts `{fetch, apiKey:"x", onResponse, maxRetries:5}` | `getStreamSimpleFn()(m,c,opts)` | runtime receives only `headers`/`maxTokens`/`temperature`/`signal`; `getTestStreamFn()` forwards `fetch`,`onResponse`,`maxRetries:0`,`timeoutMs` |
| E28 | health pill registers and precedence | decision-table | L1 | automated | `derivePillView` inputs for every outcome; custom row with probe `{ok:true,modelCount:7}` + completion `not-usable` | derive | 11 distinct words; precedence case → "Connected · 7 models" plus reason line |
| E29 | Test affordance per row | decision-table | L1 | automated | rows: ambient env, env with var, OAuth, copy, custom | `rowTestAffordance(row)` | ambient → no Test, "Not testable here"; all others → Test with `source` auth/custom and accessible name "Test <name>" |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | every connected row offers Test | state-transition | L3 | automated | custom endpoint `fakellm` → `fake-llm.ts` base URL, saved | click Test on its row | pill goes "Testing…" → "Responds"; line shows the model id and a latency in ms; fake server recorded 1 request with `max_tokens` 16 |
| F2 | runs once after a credential change | async-convergence | L3 | automated | new custom endpoint form pointing at `fake-llm.ts` | Save | without a click the row converges to "Responds" within 50 s; fake server recorded exactly 1 completion request |
| F3 | test with another model | state-transition | L3 | automated | `fakellm` lists `fake-a`, `fake-b` | ⋮ → "Test with another model…" → choose `fake-b` → Run test | first option starts with "Automatic"; fake server's last request model = `fake-b`; line names `fake-b` |
| F4 | the row says what the last test found | fault-injection (abort) | L3 | automated | `fake-llm.ts` answers 401 with body echoing the bearer key | click Test | pill "Key rejected · 401"; inline error with Copy details; page text never contains the key |
| F5 | icon-only Test on a phone | EP | L3 | automated | viewport 375 px | load Providers | Test button has no visible label text and an accessible name "Test fakellm" |
| F6 | rows follow a running test | async-convergence | L1 | automated | `useFollowTesting` with fake timers; reads keep reporting `testing` | advance 60 s | re-read count = floor(50/1.5)+1 ±1; stops at 50 s; final row state = last finished result; credential-change event dispatched 0 times |
| F7 | visual parity with the accepted mock | visual/subjective | — | manual-only | Providers page, dark + light, 1200 / 375 px | human compares to mock `2026-12-10-provider-completion-test` | [judgment: pill words, line rhythm and button order match the accepted mock] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | never reach a refused target | fault-injection (abort) | L1 | automated | custom Base URL `http://169.254.169.254/v1` (lookup stubbed) | test (manual and scheduled) | 0 socket connects to that address; answer `ok:false` |
| X2 | redirect refused | fault-injection (abort) | L1 | automated | fake server answers `302 Location: http://127.0.0.1:<own port>/` | test | the Location target receives 0 requests; `outcome:"failed"`, reason "redirect refused" |
| X3 | 15 s limit | fault-injection (delay) | L1 | automated | fake server sends 200 headers then stalls | test with fake timers, advance 15 s | request aborted; `outcome:"timeout"` |
| X4 | single attempt on 429 | fault-injection (abort) | L1 | automated | fake server answers 429 | test | `outcome:"rate-limited"`, `status:429`; fake server request count = 1 |
| X5 | status mapping | decision-table | L1 | automated | fake server answers 401, 403, 404, 500; 200 then stream error "model not found" | test each | `auth-rejected`, `auth-rejected`, `model-unavailable`, `failed`, `model-unavailable` |
| X6 | error scrubbing | fault-injection (abort) | L1 | automated | 401 body echoes `Authorization: Bearer sk-sent-1`, header `X-Team: s3cret` value, `?key=q-9` | test | `error` contains none of `sk-sent-1`, `s3cret`, `q-9`; length ≤ 500 |
| X7 | runtime not ready | fault-injection (delay) | L1 | automated | `registryIdle()` never resolves | manual test (fake timers, 15 s) | `outcome:"pending"`; 0 calls; no cache entry |
| X8 | coalescing refresh | state-transition | L1 | automated | refresh R1 in flight (gated) | call `refreshModelRegistry()` twice during R1 | exactly 2 runs total; both late callers resolve after run 2; run 2 reads the post-call auth.json |
| X9 | no false failure after sign-in | state-transition | L1 | automated | auth.json gains `anthropic` OAuth while an earlier refresh is in flight | `scheduleCompletionTest` | answer is not `not-usable`/no-credential; stream fn called for `anthropic` |
| X10 | half-built registry | state-transition | L1 | automated | `initModelRegistry` paused before `loadBlocks` resolves | test requested | stream fn not called until init completes; answer then uses block data |
| X11 | marks before response (sign-in) | state-transition | L1 | automated | OAuth flow for `anthropic` completes | first `GET /api/provider-auth/status` after `finish("complete")` | `anthropic` row has `testing:true`; `anthropic-api` env row is not scheduled |
| X12 | marks before response (key save) | state-transition | L1 | automated | — | `PUT /api/provider-auth/api-key` for `openai` | response `row.testing === true`; one test scheduled for `openai` |
| X13 | whole-map save | decision-table | L1 | automated | map {a: unchanged, b: changed, c: new}, removed d | `PUT /api/providers` | tests scheduled for b and c only; d's cached result removed |
| X14 | no Connected row | EP | L1 | automated | package provider `acme-pkg` under "From packages" | `PUT /api/provider-auth/api-key` for it | 0 tests scheduled |
| X15 | network guard | EP | L1 | automated | non-loopback unauthenticated origin | `POST /api/provider-auth/test` | rejected by the guard; 0 stream calls |

---

## Coverage summary

- Requirements covered: 13/13 delta requirements (11 provider-connection-test ADDED/MODIFIED incl. health pill; provider-auth-ui Test, picker, result line, follow-up)
- Scenarios by class: edge 29 · perf 0 · frontend 7 · error 15
- Scenarios by level: L1 44 · L2 0 · L3 5 · manual 1
- Scenarios by disposition: automated 50 · manual-only 1

## New infra needed

- none — L3 reuses `tests/e2e/team/fake-llm.ts` (OpenAI-compatible fake) registered as a custom endpoint.
