# Test Plan — add-dictation-plugin

Stage: design   Generated: 2027-01-01

Tests wait for a named signal (state, event, message) or a fake clock, never for a fixed real time.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| E1 | Composer slot | decision table | L1 | automated | slot claimed / not claimed / claim without `ariaLabel` | composer renders | claimed: control is the element directly before the action cluster; not claimed: toolbar children equal today's list; no `ariaLabel`: manifest rejected |
| E2 | Bounded composer handle | state-transition | L1 | automated | draft `refactor the auth`, caret after `auth`, focus on another button | claim calls `insertAtCursor("use the helper")` | draft is `refactor the auth use the helper`, caret at 32 |
| E3 | Claims may handle composer keys first | decision table | L1 | automated | composer shows a recalled prompt and a handler consumes `Esc` / does not | `Esc` pressed in the textarea | consumed: draft still the recalled prompt and `onAbort` not called; not consumed: saved draft restored as today |
| E4 | Composers without a session | EP | L1 | automated | folder A page, folder B page, session s1, embedded chat of s1 | each composer renders | `composerKey` is `folder:<A>`, `folder:<B>`, `s1`; the embedded chat renders no slot |
| E5 | Engines are interchangeable | decision table | L1 | automated | every registered engine with its own harness | partial, final, replace, backlog, finish complete and incomplete, cancel, error | host text equals the harness script's literal text in each case; nothing emitted after cancel |
| E6 | Engines are interchangeable | EP | L1 | automated | a test engine with one secret, one select and one text field, in both lists / in one list only | settings render; lists are compared | its three fields render and its select value reaches `open`; one list only: the list test fails naming the engine |
| E7 | Dictation length limit | BVA | L1 | automated | fake clock at 9:29, 9:30, 9:59, 10:00 of recording | frames keep arriving | no warning at 9:29; warning at 9:30; recording at 9:59; at 10:00 capture stopped and text inserted |
| E8 | Recording state is honest | state-transition | L1 | automated | engine that opens 2 s after the microphone, 20 numbered frames before that | engine opens | engine receives frames 1..n once each in order; state was `recording` from the first frame |
| E9 | Only one dictation records at a time | illegal edge | L1 | automated | composer A recording / A finishing | start in composer B | A recording: A's capture is ended first; A finishing: B records and A's text still arrives for A only |
| E10 | Fallback never silently sends audio to a cloud service | decision table | L1 | automated | engine on-device / cloud; fallback none / on-device / cloud; fallback ready / not ready; answer yes / no / none | engine fails after 5 s of speech | cloud engine is opened only after a yes, asked again in the next dictation; a ready on-device fallback gets all frames from frame 1; otherwise Retry, Insert, Discard are offered |
| E11 | Changing keys and installing need operate authority | decision table | L1 | automated | caller observe / control / operate / trusted network without credentials / no identity seam | each of the 6 routes is called | status, assets, prepare: from `control` up; install and credential: only operate authority; refused calls leave the stored key and the provider fake untouched |
| E12 | Short-lived session keys | BVA | L1 | automated | 19, 20, 21 prepares in 60 s by one user; another user meanwhile | prepare is called | 1..20 succeed; 21 is 429 with `Retry-After` and no provider call; the other user succeeds; after 60 s the first succeeds again |
| E13 | Dictation is observable without content | invariant | L1 | automated | key `sk-test-123`, hint `Ceph`, a provider refusal | prepare fails | one log entry with engine and error code; no entry contains `sk-test-123` or `Ceph`; response is `Cache-Control: no-store` |
| E14 | Mixed languages | EP | L1 | automated | languages `["hu","en"]`, hints `["Vitest"]` | connection opens | start message has `language_hints` `["hu","en"]` and terms `["Vitest"]`, and no `api_key` field; subprotocols are `soniox-api-key` and the key |
| E15 | tinyasr engine | EP | L1 | automated | committed 5 s English clip and a small recorded fixture of engine events; real WASM with a model when one is installed locally | clip is pushed in 100 ms frames | final text equals the committed literal transcript; the model part is skipped with a visible reason when no model is present |
| E16 | tinyasr engine | BVA | L1 | automated | fake worker 4.9 s and 5.1 s behind; idle for 4:59 and 5:00 | backlog event; fake clock | notice only above 5 s and no frame dropped; worker ended only at 5:00 and started again by the next dictation |
| E17 | Mic control / Cancel | decision table | L1 | automated | focus in textarea / mic / strip / chat; state starting / recording / finishing; agent streaming | `Esc`; then the Cancel button | focus inside the first three: dictation discarded, draft unchanged, `onAbort` not called; focus in chat: `Esc` does nothing to the dictation, the Cancel button does |
| E18 | Unavailable microphone explains itself | decision table | L1 | automated | insecure page; observe-only device; no key; language unsupported; not installed | composer renders | mic visible with `aria-disabled` and a different reason text for each; click starts nothing |
| E19 | Dictation settings | BVA | L1 | automated | 99, 100, 101 hints; 64 and 65 characters; duplicate; control character; branch name with a newline | settings saved and a dictation starts | at most 100 distinct terms, 65-character term refused with a message, control characters removed |
| E20 | Engine selection | decision table | L1 | automated | default tinyasr; device override soniox / none / unknown id | dictation starts | soniox / tinyasr / tinyasr with the override removed; the server config is unchanged in all cases |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|---|---|---|---|---|---|---|---|
| P1 | tinyasr engine | throughput | L1 | automated | 60 s Hungarian clip, `low_cpu`, one thread | real-time factor above 1.0; WASM memory below 128 MiB | one clip, model installed |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|---|---|---|---|---|---|---|---|
| F1 | Region above the composer | state-convergence | L3 | automated | session with a canvas chip, an open dock and the YOLO line | dictation starts | from top to bottom: strip, chip tray, dock, card; dock bottom touches the card; textarea and toolbar stay inside the viewport |
| F2 | Region above the composer | BVA | L3 | automated | 375x400 viewport (phone with keyboard) and 100 recognised words | strip fills | strip scrolls inside itself; textarea and mic stay visible; mic target is at least 44x44 px |
| F3 | Finished text is not lost | state-transition | L1 | automated | session A recording / finishing, drafts A and B with own text | switch to B; page hidden; return to A | B's draft unchanged; capture ended; A offers the text with Insert, Copy, Discard |
| F4 | Live text is separate from the draft | invariant | L1 | automated | user types `abc` while 3 partials and 2 finals arrive | stop | draft is exactly `abc` before stop and `abc ` plus the final text after, in one change |
| F5 | tinyasr engine | state-convergence | L3 | automated | CSP and Trusted Types on `enforce`, stub model | engine preloads, then the server becomes unreachable, then a dictation runs | worker, worklet and WASM start with zero violations; `eval("1")` is blocked; no request is made during the dictation |
| F6 | Stopping inserts once and never sends | state-convergence | L3 | automated | Chromium fake microphone, mocked prepare route and mocked Soniox socket | mic, speech, Done; then again with `Esc` | strip shows the text while the draft is empty; then the draft holds it once; no prompt was sent; after `Esc` the draft is unchanged |
| F7 | Audio is captured on the client | invariant | L3 | automated | same run, all requests and socket frames to the dashboard recorded | dictation of 10 s ends | no audio frame and no recognised text reached the dashboard server |
| F8 | Unavailable microphone explains itself | EP | L3 | automated | page opened on a non-loopback `http://` address; then permission denied on localhost | composer renders; mic clicked | reason names HTTPS; second case names the permission; the prepare route was never called |
| M1 | Dictation quality | visual/subjective | — | manual-only | dictate 10 real Hungarian prompts with English terms, once with Soniox and once with tinyasr | read the drafts | [judgment: usable without retyping; note dropped phrases] |
| M2 | Audio is captured on the client | visual/subjective | — | manual-only | phone over the tunnel, dashboard on another machine | dictate, lock the screen once | [judgment: text arrives, microphone indicator goes off] |
| M3 | Live text | visual/subjective | — | manual-only | real speech on a laptop and a phone | watch the strip while speaking | [judgment: readable, no distracting movement] |
| M5 | Soniox engine | visual/subjective | — | manual-only | a key with both permissions; 20 s of speech; a connection that opens late | dictate, press Done | [judgment: right text, nothing missing from the replayed part at 10x real time] |
| M4 | tinyasr engine | visual/subjective | — | manual-only | one real phone, tinyasr, two minutes of speech | dictate, press Done | [judgment: no lasting "slower than your speech" notice; note phone model and delay after Done] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|---|---|---|---|---|---|---|---|
| X1 | Browser microphone source | fault injection | L1 | automated | track `ended` event; `NotAllowedError`; `NotFoundError`; 5 s of zero samples; Electron user agent | while starting or recording | reasons `device-lost` (captured part delivered), `permission-denied`, `no-device`, no-sound notice with the device name, `blocked-by-app`; every track stopped |
| X2 | Long-lived keys stay on the server | fault injection | L1 | automated | no key; store locked; provider 401; provider 403; provider hangs | status and prepare | reasons `needs-key`, `store-locked`, `key-refused`, `key-lacks-permission`, `provider-unreachable`; no response contains any part of the key |
| X3 | Soniox engine | fault injection (abort) | L1 | automated | fake socket closes at 4 s of speech; second connection opens after 2 s / never | speech continues | opens: second prepare made, all audio resent, text equals the full literal; never: failure after 10 s and fallback rules run |
| X4 | Soniox engine | fault injection (delay) | L1 | automated | 30 s of audio unsent at stop; `<fin>` never arrives | stop, fake clock | all 30 s are sent before the 5 s limit starts; at its end the text is delivered with `complete: false` |
| X5 | Soniox engine | EP | L1 | automated | `<fin>` and `<end>` tokens in the output; auth error message after `onopen` | messages arrive | no marker in any text; error code is `auth`, not `network` |
| X6 | On-device model files | fault injection | L1 | automated | download with one changed byte; server stopped at 50 %; unknown SHA; `..%2f` in the path | install; restart; GET asset | file deleted and `install-failed`; `needs-install` after restart; 404 without a read outside the directory |

## Coverage summary

- Requirements covered: every requirement of the six delta specs except "Engine description is shown to the user", which task 7.3 verifies
- Scenarios by class: edge 20 · perf 1 · frontend 11 · error 6
- Scenarios by level: L1 29 · L2 0 · L3 6
- Scenarios by disposition: automated 35 · manual-only 5

## New infra needed

- none. L3 mocks the prepare route and the Soniox socket in Playwright, so no test engine ships in the product.
