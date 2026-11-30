# Test Plan — background-subagent-ux

Stage: design   Generated: 2026-11-30

Hard-gate clarifications were resolved with the user before writing this plan:

- Running agents in an AgentControl result are ordered by their most recent frame first.
- Queued agents are not rendered as rows; the header counts them.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | agent-control-rendering: only the named agents | EP | L1 | automated | `details.agents` = [Audit asking, DocScribe done, Explore running]; `toolInput.ids` = [Audit's bg id, DocScribe's bg id] | render the AgentControl `wait` result | exactly 2 rows (Audit, DocScribe); no row titled Explore |
| E2 | agent-control-rendering: running rows capped | BVA | L1 | automated | `wait` without ids returning 1 asking + N running, N ∈ {5, 6, 22} | render | N=5: 5 running rows, no "more" line; N=6: 5 rows + "1 more running · Show all"; N=22: 5 rows + "17 more running · Show all"; the asking row is present in every case |
| E3 | agent-control-rendering: header summary | BVA | L1 | automated | results with 3 and with 4 agents | render | 3 agents: header has no per-state summary; 4 agents: header shows counts, e.g. "1 asking · 1 done · 2 running" |
| E4 | agent-control-rendering: queued only counted | EP | L1 | automated | 2 running + 2 queued agents | render | 2 rows; header contains "2 queued" |
| E5 | agent-control-rendering: order | decision-table | L1 | automated | agents: finished-older (ended before the call), running r1 (last frame t=10), running r2 (last frame t=20), asking, finished-in-result | render | row order: asking, finished-in-result, r2, r1, finished-older |
| E6 | agent-control-rendering: id resolution | decision-table | L1 | automated | `steer` result `results[].id` = (a) a bg id present in `details.agents`, (b) a bg id known only from the client's `backgroundId`, (c) an unknown id `bg-zzz` | render | (a) and (b) render the agent's name and task; (c) renders one minimal row titled `bg-zzz` with the result text |
| E7 | agent-control-rendering: fallback | EP | L1 | automated | action `messages`; and a `wait` result whose `details` has no `agents` | render | the tool's text result renders as plain preformatted text; no agent rows |
| E8 | agent-control-rendering: Stop all visibility | BVA | L1 | automated | listed agents with 1 running, then 2 running | render header | 1 running: no "Stop all running"; 2 running: "Stop all running" is shown |
| E9 | subagent-chat-entries: mail event card | EP | L1 | automated | `subagents:mail` body produced by the producer 0.8.x `render()` format: question for bg-9f01de, `done` bg-77c0aa, `failed` bg-50aa21 | render the custom-entry claim | header "Background subagent updates · 3 events"; rows in order: asking (question text), tick (result line), red mark (error); DOM contains no "AgentControl(" and no "→" |
| E10 | subagent-chat-entries: unparseable mail | EP | L1 | automated | mail body "Background subagent updates:\n\nsomething else" | render | body shown verbatim as plain preformatted text; no rows |
| E11 | subagent-chat-entries: untrusted text | EP (malicious) | L1 | automated | question text `<img src=x onerror=alert(1)>` and `[link](javascript:x)` | render mail card | the strings appear as literal text; the rendered DOM has no `img` element and no `a` element from them |
| E12 | subagent-chat-entries: run entry outcomes | decision-table | L1 | automated | `subagents:run` bodies: status completed + result; stopped; failed + result; no status + result; no status + no result; JSON truncated mid-object | render | tick + result line; stop mark + "stopped"; red mark + error line; tick + result line; plain text; plain text |
| E13 | subagent-liveness-reconcile: ask-line parsing | EP | L1 | automated | producer list `asking` strings: (a) `⏸asking q3 "Include tests?" (12s) → AgentControl(reply bg-1 q3)`; (b) a question containing `"quoted"` words; (c) `⏸asking q4 <garbled>`; (d) `garbage` | bridge maps the list answer to a snapshot entry | (a) `{questionId: "q3", question: "Include tests?"}`, no "AgentControl("; (b) the full question including its inner quotes; (c) `{questionId: "q4"}` with no text; (d) `asking` set with no id or text |
| E14 | background-subagent-display: row content per state | decision-table | L1 | automated | `BackgroundAgentRow` with state running, asking, completed, stopped, failed, queued | render | icon, meta and latest line per the design D4 table; never `· N steps`, never a `bg-` id, never the new-window icon; queued: Open disabled and `#N in queue` or `pending` |
| E15 | background-subagent-display: foreground keeps steps | EP | L1 | automated | started-frame-only foreground agent `batch-applier-b`, and the same as a background agent | render dock rows | foreground meta `batch-applier-b · N steps`; background row has no steps meta |

### Performance

No requirement in this change states a latency or throughput budget. The reconcile load bound is a correctness rule and is covered by X3.

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | subagent-run-lifecycle: asking state | state-transition | L1 | automated | background agent A running | apply `subagent_question {id: "bg-9f01de", agentId: A, question_id: "q3"}`, then `subagent_answer` | after the question: A asking, `backgroundId` = `bg-9f01de`; after the answer: A running, not asking |
| F2 | subagent-run-lifecycle: late question (illegal edge) | state-transition | L1 | automated | A `completed` | apply `subagent_question` for A | A stays completed and not asking |
| F3 | subagent-run-lifecycle: terminal clears asking | state-transition | L1 | automated | A asking | apply each of `subagent_completed`, `subagent_failed`, an untracked snapshot heal | A is terminal and not asking in each case |
| F4 | subagent-run-lifecycle: replay parity | state-convergence | L1 | automated | a recorded frame list: created, started, question, answer, question | reduce live, then replay the stored list into a fresh state | both states are deep-equal: A asking `q5` |
| F5 | subagent-run-lifecycle: forward declaration | EP | L1 | automated | `SUBAGENTS_FORWARD_DECLARATION` | inspect + validate with the shared declaration validator | `subagents:question` and `subagents:answer` declared as `stream` keyed `agentId`; no channel for idle, disposed, steer, mail or wait; the validator accepts it |
| F6 | background-subagent-display: asking row pinned in its group | state-convergence | L3 | automated | 1 asking + ≥ 6 running background agents (lane body overflows 200 px) | scroll the Processes lane body to its bottom | the asking row's bounding box stays at the top of the lane's visible area while the background group is in view |
| F7 | agent-tool-rendering + subagent-popout-view: Open goes to the page | state-transition | L3 | automated | a foreground `Agent` call has finished | click the card's Open, then go back | URL is `/session/<sid>/subagent/<agentId>`, no `[role=dialog]` exists; after Back the session chat is shown (rewrites `tests/e2e/subagent-detail-dialog.spec.ts`) |
| F8 | agent-control-rendering against the real producer | state-convergence | L3 | automated | two background agents, then a parent `AgentControl wait` naming both | the wait returns | the AgentControl result shows exactly 2 rows, each with a tick and its result line; no raw `[bg-…]` text block |
| F9 | subagent-chat-entries: mail against the real producer | state-convergence | L3 | automated | one background agent finishes while no `wait` is active | the producer pushes `subagents:mail` | the chat shows "Background subagent updates · 1 event" with one tick row; the DOM contains no "AgentControl(" |
| F10 | subagent-chat-entries: run entry against the real producer | state-convergence | L3 | automated | a background agent completes | the producer appends `subagents:run` | the chat shows one row with a tick and the result line, and no "extension entry" generic card |
| F11 | agent-control-rendering: Show all | state-transition | L1 | automated | 22 running in a result | click Show all | 22 running rows render in place; the "more running" line is gone |
| F12 | agent-control-rendering: Stop all confirms | state-transition | L1 | automated | 3 running + 1 asking + 1 finished listed | click Stop all running, then Cancel; then again and Stop all | Cancel: 0 stop requests; Stop all: exactly 3 `requestSubagentStop` calls, one per running agent |
| F13 | subagent-popout-view: renames + aliases | EP | L1 | automated | plugin client exports | import `SubagentDetailPage`, `SubagentDetailClaim` and the deprecated `SubagentPopoutPage`/`SubagentPopoutClaim`; render `SubagentDetailView mode="popout"` and `mode="page"` | the aliases are identical to the new exports; both modes render the same page layout |
| F14 | url-routing: App.tsx import ban | EP | L1 | automated | `packages/client/src/App.tsx` | the existing static-analysis test with the ban list extended to `SubagentDetailPage`/`SubagentDetailClaim` | no import of the old or new names from the subagents plugin |
| F15 | background-subagent-display: visual coherence | visual/subjective | — | manual-only | dock, AgentControl result and event cards in light and dark themes | a human compares them | [judgment: the rows look like one component, and the icons read clearly in both themes] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | subagent-liveness-reconcile: quiet threshold | BVA (fake timers) | L1 | automated | live background agent A; no frames after t=0 | advance the clock to 29 s, then to 30 s and run the next 15 s check | no `subagents:list` before 30 s; exactly one by the first check at or after 30 s |
| X2 | subagent-liveness-reconcile: streaming agent | EP | L1 | automated | A emits `subagents:delta` every 5 s | advance 120 s | 0 quiet-row `subagents:list` queries |
| X3 | subagent-liveness-reconcile: load bound | BVA | L1 | automated | A silent for 300 s; every answer lists A `running` | advance 300 s | ≤ 10 queries (one per 30 s) |
| X4 | subagent-liveness-reconcile: quiet snapshot never ends by absence | fault-injection (partial answer) | L1 | automated | A and B running | apply a `kind: "quiet"` snapshot with no entries, then one listing only B | A and B stay running in both cases; a `kind: "init"` empty snapshot still ends both as untracked (existing rule) |
| X5 | subagent-liveness-reconcile: quiet snapshot applies listed status | state-transition | L1 | automated | A running in the client | apply a quiet snapshot listing A `completed` | A completed, leaves the lane |
| X6 | subagent-liveness-reconcile: no live agents | EP | L1 | automated | no tracked live agent | advance 120 s | no interval is armed and no query is sent |
| X7 | subagent-liveness-reconcile: asking is not quiet | EP | L1 | automated | A asking, silent for 120 s | advance 120 s | 0 quiet-row queries |
| X8 | subagent-liveness-reconcile: reload does not multiply the timer | fault-injection (reinit) | L1 | automated | bridge entry initialized, A tracked | initialize the bridge entry a second time; emit frames on the bus to both instances' handlers; advance 60 s with A quiet | exactly one active interval; the old instance's handlers update nothing and send no query; ≤ 2 queries in total |
| X9 | subagent-liveness-reconcile: steer ghost signal | decision-table | L1 | automated | `subagents:steer` with result `not_alive` for a tracked live agent; `not_alive` for an untracked agent; `ok` for a tracked agent | observe each on the bus | 1 query; 0 queries; 0 queries |
| X10 | subagent-liveness-reconcile: observable | EP | L1 | automated | a quiet reconcile runs with 2 quiet agents and an answering producer | run it | one debug log line containing the session id, `quietAgents: 2` and `answered: true` |
| X11 | subagent-liveness-reconcile: snapshot entry shape | EP | L1 | automated | producer list rows with `id`, `agentId`, `status`, `asking` | the bridge publishes the snapshot | each entry carries `agentId`, the `bg-` id, `status`, parsed `asking`, `kind`; the slot key stays `scope: "registry"` |
| X12 | subagent-liveness-reconcile: lost end frame heals | fault-injection (abort) | L3 | automated | a background agent's end frame dropped by the force-shed injector | wait up to 45 s | the dock row leaves the running state without a reload |

---

## Coverage summary

- Requirements covered: every ADDED, MODIFIED and RENAMED requirement in the delta specs has at least one row. The REMOVED dialog requirement is covered by F7 asserting there is no dialog.
- Scenarios by class: edge 15 · perf 0 · frontend 15 · error 12
- Scenarios by level: L1 35 · L2 0 · L3 6
- Scenarios by disposition: automated 41 · manual-only 1

## New infra needed

- **Harness producer pin.** `docker/Dockerfile` `ARG PI_DASHBOARD_SUBAGENTS_VERSION` 0.7.0 → 0.8.1. AgentControl, `subagents:question`, `subagents:mail` and `subagents:run` need 0.8.x. This affects F8, F9, F10, F6 and X12.
- **Faux model drivers** for the harness (next to the existing `[[faux:subagent-background]]`):
  - a background child that asks a question (F6);
  - a parent turn that calls `AgentControl wait` with ids (F8);
  - a turn that starts ≥ 6 background agents (F6).
