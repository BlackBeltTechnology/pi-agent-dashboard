# Test Plan — add-designed-subagent-cards

Stage: design   Generated: 2026-12-05

No clarification gaps: every requirement in the five delta specs fills the Triple with concrete values. Thresholds:
- 6 lines / 420 chars clamp;
- 4 000-char store string cap;
- 20-item store array cap;
- 300 / 600 s wait budget;
- 500-char producer mail summary.

Harness exemplars:
- L1 plugin client: `packages/subagents-plugin/src/client/__tests__/AgentControlRenderer.test.tsx`, `SubagentEntryCards.test.tsx`, `SubagentRunCard.projector.test.tsx`, `BackgroundAgentRow.test.tsx`.
- L1 server: `packages/server/src/__tests__/session-routes-custom-entry.test.ts`, with the owner-gate pattern from `session-routes-tool-result.test.ts`.
- L3: `tests/e2e/background-subagent-cards.spec.ts`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | agent-control-rendering › Subagent rows show the full outcome on demand | BVA | L1 | automated | outcomes of exactly 6 lines / 419 chars; 7 lines; 420 chars; 421 chars | render a finished roster row | 6 lines and 419/420 chars render in full with no toggle; 7 lines and 421 chars render a 6-line plain-text preview + "Show full result" with `aria-expanded="false"` |
| E2 | agent-control-rendering › full outcome on demand | state-transition | L1 | automated | 40-line markdown review with a link on line 20 | click "Show full result", then "Show less" | expanded: markdown rendered, all 40 lines, toggle "Show less" `aria-expanded="true"`; collapsed again: plain 6-line preview, no `a` element in the preview |
| E3 | agent-control-rendering › full outcome on demand (security) | EP | L1 | automated | outcome `<img src=x onerror=alert(1)>` + `[x](javascript:alert(1))` | render expanded | no element has an `onerror` attribute; no `a[href^="javascript:"]` |
| E4 | agent-control-rendering › full outcome on demand | EP | L1 | automated | outcome containing `\n…[1200 chars hidden]…\n` | render | "Cut in transit" note shown under the outcome |
| E5 | agent-control-rendering › Subagent rows open the subagent only when it is loaded | decision-table | L1 | automated | 5 state fixtures: (a) agentId X in state, no other carries bg-a1; (b) agentId X in state, Y carries bg-a1; (c) agentId X not in state, Y carries bg-a1; (d) no agentId, exactly one carries bg-99; (e) no agentId, two carry bg-99 | render a row for bg-a1 / bg-99 | (a) Open `href=/session/<sid>/subagent/X` (path-encoded); (b)(c)(e) disabled Open titled "Not loaded in this view"; (d) Open to that agent |
| E6 | agent-control-rendering › open rule | EP | L1 | automated | two `general-purpose` subagents in state; result row for unresolved `bg-99` titled `general-purpose` | render | Open disabled (no displayName/type match) |
| E7 | agent-control-rendering › open rule | EP | L1 | automated | sessionId `a b/c`, agentId `x/y` resolved | render | href is `/session/a%20b%2Fc/subagent/x%2Fy` |
| E8 | agent-control-rendering › Only the agents the call names are shown | decision-table | L1 | automated | `wait` ids variants: `["bg-3817a3"]`, `["bg-38"]` (unique prefix), `["c6cbe8a9"]` (agentId prefix), `["bg-3"]` matching two ids | render result listing bg-3817a3 (agentId c6cbe8a9-…) and bg-3a0000 | exact, unique-prefix and agentId-prefix each show only bg-3817a3; the ambiguous prefix `bg-3` shows no row for either |
| E9 | agent-control-rendering › Only the agents the call names (unresolved) | EP | L1 | automated | ended wait, progress-only `["bg-zz"]`, not blocking; cancel result `bg-77aa01` outcome `not_found` | render | bg-zz row titled `bg-zz` with Unknown pill; bg-77aa01 row with Not found pill; neither shows Stopped |
| E10 | agent-control-rendering › Rows are ordered and running rows are capped | BVA | L1 | automated | wait without ids: 1 asking, 1 finished, 12 running; also 5 and 6 running | render | 12: asking, finished, 5 running rows, "7 more running · Show all", header "1 asking · 1 done · 12 running"; 5 running → no "more" line; 6 → "1 more running" |
| E11 | agent-control-rendering › Rows are ordered (one line) | EP | L1 | automated | running agent with type, task, activity, stats | render under cap | row DOM height of one line: title, id, pill, `task · activity`; no stats line element |
| E12 | agent-control-rendering › roster fallback | EP | L1 | automated | `wait` details `agents: "[array truncated]"` (22 agents through the store) | render | result text shown as plain text with note "Too many agents to list here"; no roster rows |
| E13 | agent-control-rendering › Stop all running asks first | decision-table | L1 | automated | wait lists 3 running, one unresolved; and 2 running with one unresolved | activate Stop all running → Stop all | 3-case: confirm reads "Stop 2 running?", exactly 2 `requestSubagentStop` calls; 2-case: no Stop all offered |
| E14 | agent-control-rendering › Stop all | state-transition | L1 | automated | wait with 2 resolvable running | Stop all running → Cancel | zero stop requests |
| E15 | agent-control-rendering › AgentControl action results render one row per result | EP | L1 | automated | reply results `[bg-5c21e0/q1 answered, bg-5c21e0/q1 not_pending, bg-5c21e0/q2 answered]`; steer `id:"bg-38"` → result `bg-3817a3 started`; unknown word `weird_word` | render | 3 rows in order with Answered, Not pending, Answered; steer row bg-3817a3 Started (not filtered by scope); unknown → Unknown pill titled `weird_word` |
| E16 | agent-control-rendering › AgentControl messages render as an entry list | decision-table | L1 | automated | messages: (a) 6 entries from 40 of 212, one error; (b) `[]` total 212 from 212; (c) `[]` total 0; (d) no entries array, text "page text"; (e) error result without entries; (f) a `wait` whose details carry a mailbox `entries` array | render | (a) header "entries 40–45 of 212", 6 lines, error line in error tone; (b) "No entries in this range"; (c) "No entries"; (d) "page text" + note "Entries not available here"; (e) only error callout; (f) roster, not an entry list |
| E17 | agent-control-rendering › AgentControl errors and wait outcomes are stated | EP | L1 | automated | steer error reason `managed_child`; wait `timedOut:true`; `interrupted:true`; `nothingToWait:true`; `clampedTimeoutS:600` | render | error callout + "Managed by another plugin; use its view."; one matching footer line per flag |
| E18 | agent-control-rendering › A blocking wait shows its time budget | BVA | L1 | automated | blocking wait startedAt now−212 s: no timeout_s; timeout_s 900; timeout_s 0; no startedAt | render | "212s of 300s"; "212s of 600s" (capped); "212s of 300s" (default); no bar without startedAt |
| E19 | agent-control-rendering › Finished rows show the call's own snapshot | state-transition | L1 | automated | wait snapshot: bg-3817a3 done, run 1, outcome "Run 1 done", tokens 41.2k; session state: same agent running run 2, tokens 398.7k | render the replayed result | row Done, outcome "Run 1 done", grouped finished-in-result, stats 41.2k (not run-2 values); Open still enabled |
| E20 | subagent-chat-entries › subagents:mail renders as an event card of rows | EP | L1 | automated | producer-format body: done for bg-f30fa1 with 8-line summary + `  → continue it: AgentControl({…})`; BLOCKED bg-5c21e0 with 3-line quoted question + reply hint; failed bg-91d4aa; `answer all at once:` line | render | "Background subagent updates · 3 events"; done row outcome = all 8 lines; question callout shows 3 lines + `q1`; no `AgentControl(` text anywhere |
| E21 | subagent-chat-entries › mail | EP | L1 | automated | summary line `→ next: run the suite` (column 0, no indent/label) and `  → continue it: something else` (indent, no `AgentControl(`) | render | both lines stay in the summary |
| E22 | subagent-chat-entries › mail | EP | L1 | automated | bodies containing `…[1200 chars hidden]…`; `«40 earlier lines hidden»` at top | render | card note "Part of this update was cut in transit"; events after the marker still render |
| E23 | subagent-chat-entries › mail (stats by run) | decision-table | L1 | automated | done event `run 1` for bg-3817a3; state agent current run 1 vs run 2 | render | run 1: stats shown; run 2: run number and worktree from the event line, no live stats |
| E24 | subagent-chat-entries › Mail body is untrusted text | EP | L1 | automated | question `<img src=x onerror=alert(1)>`; summary `<img src=x onerror=alert(1)>` + `[x](javascript:alert(1))`; body with no event line | render | question literal text, no `img`; summary has no `onerror` / `javascript:` href; unparseable body → `<pre>` unchanged |
| E25 | subagent-chat-entries › mail | EP | L1 | automated | mail row without entryId with 900-char summary | render, click "Show full result" | local expand only; `onToggle` not called; no "Show run details" |
| E26 | subagent-chat-entries › subagents:run renders as one row | decision-table | L1 | automated | statuses completed / idle / stopped (no result) / error / failed / aborted / unknown `zzz`; no status + result; no status + no result | render | Done, Done, Stopped (no outcome block), Failed (error callout), Failed, Aborted; `zzz` and no-status-no-result → plain `<pre>`; no status + result → Done |
| E27 | subagent-chat-entries › run (identity) | EP | L1 | automated | entry with subagentType CodeReviewer, description, turnCount 70, tokens "119.1k", durationMs 236087, run 1; old entry with id/agentId/run/status/result only and agent not in state | render | "CodeReviewer", description, "run 1 · turn 70 · 119.1k tokens · 3m 56s"; old entry titled with `bg-` id + outcome |
| E28 | subagent-chat-entries › A run card loads its full entry on demand | state-transition | L1 | automated | card with entryId; body result 4 000 chars with store marker; payload: 12 000-char result + 20 entries + `entriesOmitted: 63` | click "Show run details" (payloadLoading true → payload) | loading: body outcome + busy toggle; loaded: outcome shows all 12 000 chars; "Run timeline" lists 20 entries + "63 earlier entries omitted" |
| E29 | subagent-chat-entries › run details | EP | L1 | automated | stopped run with no result and entryId; unparseable body with entryId; card without entryId | render | first two offer "Show run details" (also on the `<pre>` fallback); no-id card offers none |
| E30 | plugin-runtime-client-loading › A plugin projects its custom entry body | EP | L1 | automated | run entry with 300-entry `details.entries`, `liveTail`, `tokensUsage`, plus scalars; `description` as object, `turnCount` as "70" | project + reduce (live and replay arms) | body keeps id, agentId, run, cwd, status, result, subagentType, tokens, durationMs, modelName; drops entries/liveTail/tokensUsage, object `description`, string `turnCount`; card renders, not JSON dump |
| E31 | custom-entry-rendering › The custom-entry payload route is owner-gated | decision-table | L1 | automated | session S owned by A, enforcement on; requests by B, by A, by unknown session | GET `/api/sessions/S/entry/e1` | B → 404 `session not found` and no file read (spy on `findSessionCustomEntry`); A → 200 with `customType` + `payload`; unknown session → 404 |
| E32 | background-subagent-display › row content (dock scope) | EP | L1 | automated | dock row for finished background agent; chat run card for same agent | render both | dock: one latest line, no `bg-` id, no run badge (unchanged); chat card: `bg-` id + "run 1" + whole outcome |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | subagent-chat-entries › run details (re-expand) | state-transition | L1 | automated | run card that loaded payload P1 | collapse, expand again (host hook clears payload, payloadLoading true) | P1 result + timeline stay visible during loading; replaced by P2 on arrival; never blank |
| F2 | agent-control-rendering › Rows are ordered (stable) | state-convergence | L1 | automated | blocking wait listing running R1, R2 | 50 alternating R2/R1 frames | DOM order R1 above R2 after every frame (existing invariant kept with new row) |
| F3 | subagent-chat-entries › run details + open rule | state-convergence | L3 | automated | docker harness: a background subagent completes (producer appends `subagents:run`), page reloaded | expand run card via "Show run details" | one `GET /api/sessions/<sid>/entry/<id>` (200); outcome + "Run timeline" visible; Open state matches plugin state (enabled when the agent is in state after replay) |
| F4 | agent-control-rendering + subagent-chat-entries (visual) | visual/subjective | — | manual-only | real session with wait, steer, list, run and mail cards | human review in dark, light and phone widths vs mock `2026-11-25-agent-control-cards` frames 1–6 | [judgment: layout, density and tone match the accepted mock — no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | subagent-chat-entries › run details (miss) | fault-injection (abort) | L1 | automated | payload request 404 (`payloadError` set) | click "Show run details" | stored result rendered as plain text (no markdown element), note "Full entry unavailable"; no timeline |
| X2 | subagent-chat-entries › run details (delay) | fault-injection (delay) | L1 | automated | payload stays loading | click "Show run details" | body outcome stays, toggle shows busy state (`aria-busy="true"`), no timeline yet |
| X3 | agent-control-rendering › unknown details | fault-injection (malformed) | L1 | automated | details `{ foo: 1 }` with text "hello"; details absent | render | plain `<pre>` "hello"; no roster |

---

## Coverage summary

- Requirements covered: 17/17 (agent-control-rendering 10, subagent-chat-entries 4, plugin-runtime-client-loading 1, custom-entry-rendering 1, background-subagent-display 1)
- Scenarios by class: edge 32 · perf 0 · frontend 4 · error 3
- Scenarios by level: L1 37 · L2 0 · L3 1 · manual 1
- Scenarios by disposition: automated 38 · manual-only 1

## New infra needed

- none
