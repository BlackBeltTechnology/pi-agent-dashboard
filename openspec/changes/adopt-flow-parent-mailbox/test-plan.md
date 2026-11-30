# Test Plan — adopt-flow-parent-mailbox

Stage: design   Generated: 2026-11-30

No clarifications are open. Every requirement has concrete values (formats, thresholds, timings, ids). All rows below are fully specified.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | flow-parent-questions: A run tracks its questions | state-transition | L1 | automated | state after `flow_started`; `flow_question { question_id: "q1", stepId: "implement", expiresAt: 1000 }` | fold `flow_answer { question_id: "q1", via: "reply", answer: "REST" }` | `questions.q1.closed` equals `{ via: "reply", answer: "REST" }`; `questionHistoryFor(state, "implement")` has length 1; `openQuestionsFor` is empty |
| E2 | A run tracks its questions (ignore rules) | decision-table | L1 | automated | state with open `q1` | fold each: `flow_answer {}`, `flow_answer { question_id: 7 }`, `flow_answer { question_id: "zz" }`, `flow_question {}` | each returns a state deep-equal to the input |
| E3 | Question state only moves forward (first close wins) | state-transition (illegal edge) | L1 | automated | `q1` closed with `via: "timeout"`, `answer: "rework"` | fold `flow_answer { question_id: "q1", via: "reply", answer: "REST" }` | `q1.closed` still `{ via: "timeout", answer: "rework" }` |
| E4 | Question state only moves forward (no reopen) | state-transition (illegal edge) | L1 | automated | `q1` closed | fold `flow_question { question_id: "q1" }` | `q1.closed` defined; `openQuestionsFor` empty |
| E5 | Question state only moves forward (runId guard) | decision-table | L1 | automated | state `runId: "r2"`; second state with `runId` absent | fold `flow_question { question_id: "q9", runId: "r1" }` into each | first: no `q9`; second: `q9` recorded |
| E6 | Question state only moves forward (terminal freeze) | state-transition | L1 | automated | state after a non-rejected `flow_complete` | fold `flow_question { question_id: "q5", stepId: "implement" }` | no `q5`; `flowStateToGraphSteps` marks no step `asking` |
| E7 | Run end closes leftover questions | state-transition | L1 | automated | open `q1` | (a) fold `flow_complete { status: "success" }`; (b) fold `flow_complete { status: "rejected" }` | (a) `q1.closed.via === "cancel"`; (b) `q1` still open |
| E8 | Live and replayed questions fold identically | invariant (equivalence) | L1 | automated | event list: start, `flow_question` q1, `flow_question` q2, `flow_answer` q2 (`answer: "REST"`) | fold live; fold the same events as `flow-event` records through `replayEntriesAsEvents` | `questions` deep-equal, including `expiresAt` and `answer` |
| E9 | Remaining time is formatted | EP + BVA | L1 | automated | `expiresAt - now` = 0 ms, 59 999 ms, 60 000 ms, 3 599 999 ms, 3 600 000 ms, 3 900 000 ms, 86 399 999 ms, 86 400 000 ms, −1 ms | `formatRemaining(expiresAt, now)` | `<1m`, `<1m`, `1m`, `59m`, `1h 0m`, `1h 5m`, `23h 59m`, `1d 0h`, `due` |
| E10 | The Question block fits any question length (options) | EP + BVA | L1 | automated | `options` = undefined, `[]`, `["REST"]`, 4 × 16-char, 5 × short, 1 × 17-char | render the collapsed block | `free answer`, `free answer`, `REST`, the 4 joined with ` · `, `5 options`, `1 options` |
| E11 | The Question block fits any question length (clamp) | BVA | L1 | automated | question of 1 200 characters | render collapsed, then click the chevron | collapsed body has the `line-clamp-2` class and `title` = full text; expanded shows full text and a numbered `<ol>` in a `max-h-32` scroll box |
| E12 | Closed questions stay in the card history | decision-table | L1 | automated | `closed` = reply+decide; reply+`"REST"`; reply+`["security","perf"]`; reply+`""`; reply+`[]`; reply only; timeout+`"rework"`; timeout only; cancel | `closeLine(q)` | `sent to the fork decider`; `answered: REST`; `answered: security, perf`; `answered`; `answered`; `answered`; `timed out, took default: rework`; `timed out`; `cancelled` |
| E13 | Closed questions stay in the card history (render) | EP | L1 | automated | completed card with `answered: REST` (notes `"matches /api/*"`) and an answer of 400 characters | render the card | history title `Questions (2)`; first line has `title` containing `matches /api/*`; the 400-char line is truncated with the full line in `title` |
| E14 | A run waiting on questions reads as waiting | decision-table | L1 | automated | (a) running, no open question; (b) only running card `implement` asks; (c) `implement` asks and `migrate` running; (d) fan-out item 0 asks and item 1 running; (e) open question and no running card | `waitingState(state)` | (a) null; (b) `{ kind: "waiting", n: 1 }`; (c) `{ kind: "mixed", n: 1 }`; (d) mixed; (e) waiting |
| E15 | An asking step is highlighted in the graph | invariant | L1 | automated | state with open questions on `implement` (agent), `gate` (fork) and `review` item 2 | `flowStateToGraphSteps` and render `FlowGraph` | `asking` true for the three nodes; `gate` keeps its fork stripe `rect`; icon `path` uses the asking colour; node and edge sets equal the no-question render |
| E16 | Ask session server validation | EP + BVA | L1 | automated | `questionId` = `""`, 64 × `a`, 65 × `a`, `null`, `7`, `"q 1"`, `"q-7f2a"`; `requestId` = absent, `"a-abc"`, `"a.b"` | `runFlowControl(..., "flow.ask-session", payload)` | emits only for 64 × `a` and `"q-7f2a"` (with valid or absent `requestId`); `{ ok: false, code: "invalid_payload" }` and no emit for the rest; `requestId: "a.b"` rejected |
| E17 | Repeated ask throttled | BVA (time) | L1 | automated | relayed `(s1, q-7f2a)` at t=0 | resend at t=29 999 ms, t=30 000 ms; send `(s1, q-81a)` at t=1 ms | t=29 999: no emit, info log, `recordRejectedAction` not called; t=30 000: emits; `q-81a`: emits |
| E18 | Throttle memory is bounded | BVA | L1 | automated | 1 001 distinct `(session, question)` pairs within 30 s | relay each, then re-send the first pair | map size 1 000; the first pair is relayed again (evicted) |
| E19 | Ask session over REST (throttled) | EP | L1 | automated | operator POST `{ sessionId, action: "flow.ask-session", questionId: "q-7f2a" }` twice within 30 s | second POST | first 200 `{ success: true }`; second 429 `{ code: "throttled" }` |
| E20 | Flow commands travel as plugin_action (run attaches, AUTO gone) | decision-table | L1 | automated | `flow.run { flowName: "research", task: "x" }`; `flow.toggle-autonomous`; automation run | dispatch each | `flow:run { flowName: "research", task: "x", notifyParent: true }`; toggle: no emit, logged unknown; automation `flow:run` has no `notifyParent` |
| E21 | Flows manifest emits lists every relayed event | invariant | L1 | automated | `packages/flows-plugin/package.json` | load the manifest; run `plugin-emits-inventory` | `emits` sorted equals the 9 events incl. `flow:ask-session` and `dashboard-flows:report-files`; no `flow:toggle-autonomous` |
| E22 | Flows plugin bridge declares the flow run channels | invariant | L1 | automated | `FLOW_RUN_DECLARATION` | read channels | 18 channels; `flow:question` / `flow:answer` `stream` key `stepId`; `flow:ask-session-result` `live`; no `flow:autonomous-mode-changed` |
| E23 | Reducer tolerates every mapped event | robustness | L1 | automated | seeded state | reduce `{}` for every declared `flow_*` type | no throw; `flow_question` / `flow_answer` / `flow_ask_session_result` leave state unchanged |
| E24 | The asking card shows the question (badges, actions) | decision-table | L1 | automated | code-decision card, `loopIteration: 2`, `loopMax: 3`, `codeTarget` and `sourcePath` set, open question | render `FlowAgentCard` | header shows `question` badge then `↻ 2/3`; action row has the code-handler, source and Details buttons; Question block after the body |
| E25 | The asking card shows the question (item card) | EP | L1 | automated | fan-out `review` with 3 items; question with `item: { index: 2 }` | render the group card | Question block inside item card `review[2]` only |
| E26 | agent-card: question accent replaces the status accent | decision-table | L1 | automated | `AgentCardShell` status running × accent {none, question} × selected {false, true} | render | none/false: yellow; question/false: purple; question/true: blue |
| E27 | The question's context block is shown as data | EP | L1 | automated | context with 2 values (one `<img src=x onerror=alert(1)>`), 2 changes, 1 upstream | expand the block and its Context section | summary `2 values · 2 files · 1 upstream`; files read `+84 -3`; no `img` element in the DOM; the markup is literal text |
| E28 | The Agent cards line counts open questions | EP | L1 | automated | 1 and 2 open questions, cards section collapsed | render `FlowDashboard` | pill text `1 question · 58m` / `2 questions · 58m`; the expanded panel header contains no question count |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Remaining time is refreshed (one 30 s clock, no per-card timers) | timer count | L1 | automated | panel with 4 asking cards and the FLOWS badge, fake timers | `vi.getTimerCount()` ≤ 2 (one panel clock, one badge clock); 0 when no open question has `expiresAt` | 5 simulated minutes |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Ask session hands an open question to the session's model | state-convergence | L1 | automated | open `q-7f2`, store empty | click **Ask session** | one `plugin_action flow.ask-session` with `questionId: "q-7f2"` and `requestId` matching `^a-[a-z0-9]{12}$`; button `disabled` |
| F2 | Sent questions are tracked per session | state-convergence | L1 | automated | pending request `a1` for `q-7f2` | `flow_ask_session_result { posted: ["q-7f2"], requestId: "a1" }` | button text **Sent**, disabled; footer `sent` |
| F3 | Sent questions are tracked (other request) | invariant | L1 | automated | `q-7f2` sent; `q-81a` pending as `a2` | result `{ posted: ["q-81a"], requestId: "a2" }` | `q-7f2` still **Sent**; `q-81a` **Sent** |
| F4 | Sent questions are tracked (closed upstream) | state-transition | L1 | automated | pending `a1` for `q-7f2` | result `{ posted: [], requestId: "a1" }` | `q-7f2` not in `sent`; no **Sent** text |
| F5 | Sent questions are tracked (no confirmation) | BVA (time) | L1 | automated | pending `a1`, fake timers | advance 4 999 ms, 5 000 ms, 29 999 ms, 30 000 ms | footer `unread` → `no confirmation` at 5 000; button disabled at 29 999, enabled at 30 000 |
| F6 | Sent questions are tracked (late result) | BVA (time) | L1 | automated | pending `a1` | result at 20 000 ms; separate run: result at 60 001 ms | 20 s: **Sent**; 60.001 s: ignored, not sent |
| F7 | Sent questions are tracked (survives collapse) | state-convergence | L1 | automated | `q-7f2` sent | unmount and remount the Agent cards section | **Sent** still shown |
| F8 | The collapsed panel offers the question (unsent only) | decision-table | L1 | automated | open `q1` (sent), `q2` (pending), `q3` (unsent) | click collapsed-header **Ask session**; then mark all sent | exactly one `flow.ask-session` for `q3`; then the button is disabled |
| F9 | Remaining time is refreshed | state-transition (time) | L1 | automated | open question `expiresAt` = now + 58 min, fake timers | advance 60 s | card, pill and header read `57m` with no new event |
| F10 | The Agent cards line counts open questions (a11y) | invariant | L1 | automated | 1 open question | render | `role="status"` element text `1 question`; the time text is outside it |
| F11 | A run waiting on questions reads as waiting (header) | state-transition | L1 | automated | waiting run; mixed run | render the expanded header | waiting: no `animate-spin` icon, `?` icon, text `waiting for answer`; mixed: `animate-spin` present, text `1 waiting for answer` |
| F12 | The collapsed panel offers the question (phone bar) | EP | L1 | automated | `isMobile` true, waiting run with 1 question at 58 min | render the collapsed bar | contains `waiting for answer` and `1 question · 58m` |
| F13 | flows-running-status-pill: waiting / mixed / Ask session | decision-table | L1 | automated | (a) running, no question; (b) waiting, 58 min; (c) mixed 1/4 | render `SessionFlowActions` | (a) spinner, `1/4 agents`, Abort; (b) `?` icon, `ship-feature · waiting`, `58m`, **Ask session** before Abort; (c) spinner, `1/4 agents`, `?1`, **Ask session**, Abort |
| F14 | Asking step end to end | state-transition | L3 | automated | docker harness, pi-flows 0.14.0, fixture flow `e2e:ask` (code node `ctx.parent.ask({ question, options: ["ship", "rework"], timeoutS: 20, default: "rework" })`) | start from the panel's Run | within 20 s: graph node `ask` has the asking class; its card shows `QUESTION`; Agent cards line shows `1 question`; collapsed header `waiting for answer`; after the timeout the node returns to normal and the history reads `timed out, took default: rework` |
| F15 | Ask session end to end | state-convergence | L3 | automated | same flow with `timeoutS: 120` | click **Ask session** on the card | a chat row with `customType` `flow:ask` naming the question appears; the button reads **Sent** |
| F16 | Live and replayed questions fold identically (reload) | state-convergence | L3 | automated | same flow while the question is open | reload the page | the same node is in the asking style and the card shows the same question and remaining minutes (±1) |
| F17 | Asking colours (contrast and look) | visual/subjective | — | manual-only | asking node, card border, pill, Question block in dark and light themes | a person compares against the mock and measures label-on-fill contrast | [judgment: purple reads as "needs an answer", distinct from loop edges; AA 4.5:1 ratios recorded in change notes] |
| F18 | Phone layout | visual/subjective | — | manual-only | 375 px viewport, waiting run | a person views the collapsed bar and an expanded asking card | [judgment: nothing overflows; the pill and Ask session stay tappable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Sent questions are tracked (older pi-flows) | fault-injection (abort) | L1 | automated | no `flow_ask_session_result` ever arrives (pi-flows < 0.14) | click **Ask session**, advance 30 s | `no confirmation` at 5 s; button enabled at 30 s; `sent` empty |
| X2 | The Question block (no expiry, older pi-flows) | EP | L1 | automated | `flow_question` without `expiresAt` / `timeoutS` and without `context` | render the card and the pill | no remaining time in the block or pill; no Context section; the clock hook is inactive |
| X3 | Run end closes leftover questions (lost answer) | fault-injection (drop) | L1 | automated | the `flow_answer` for `q1` is dropped | fold `flow_complete { status: "success" }` | `q1` closed `cancel`; history `cancelled`; no asking node |
| X4 | flow-question-routing: Flows-plugin ships a bridge entry | invariant | L1 | automated | flows bridge with a mock `pi.events` | activate the bridge | no `prompt:register-adapter` emit; manifest `bridge` field non-empty and the file exists |
| X5 | flow-question-routing: old PromptBus flow prompt degrades | fault-injection (legacy producer) | L1 | automated | `PromptRequest` with `metadata.flowId: "f"` (pi-flows < 0.11) | dispatch through the prompt bus | claimed by the default adapter as `generic-dialog`, `placement: "inline"` |
| X6 | Run attaches (fixtures stay deterministic) | regression | L3 | automated | e2e fixture flows set to `ask: false` on pi-flows 0.14.0 | run the existing flows Playwright specs (`flow-fanout-decision`, `flow-code-node-tools`, `flow-roundtrip`) | all pass; no step renders in the asking style |
| X7 | AUTO removed | invariant | L1 | automated | idle and running panels | render `FlowDashboard` | no button with `aria-pressed`; `FlowState` has no `autonomousMode`; `flowsSessionState` has no `lastAutonomousMode` |

---

## Coverage summary

- Requirements covered: 22/22
  - `flow-parent-questions`: 16
  - `flows-plugin`: 3
  - `flow-event-bridge`: 1
  - `flows-running-status-pill`: 1
  - `agent-card`: 1
- Covered through existing suites: `flow-question-routing` (X4, X5), `flow-controls` / `flow-pre-run-attach` / `flow-summary-view` (X7, E6, E13).
- Scenarios by class: edge 28 · perf 1 · frontend 18 · error 7
- Scenarios by level: L1 47 · L3 5 · — 2
- Scenarios by disposition: automated 52 · manual-only 2

## New infra needed

- A docker e2e fixture flow `e2e:ask` under `docker/fixtures/sample-git/.pi/flows/flows/e2e/ask/`. It is a single code node that calls `ctx.parent.ask` with `options: ["ship", "rework"]`, `timeoutS` (20 for F14, 120 for F15; selected by a flow input) and `default: "rework"`, so the question opens without a model. Model-free and deterministic. Used by F14–F16.
