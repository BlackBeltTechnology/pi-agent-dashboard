# Design

## Context

See proposal.md - Why. Facts below come from the published pi-flows 0.14.0 package (0.13.0 for comparison) and this repo.

pi-flows 0.14 bus surface:
- `flow:question`: the open question.
  - Fields: `question_id`, `runId`, `stepId`, `agent`, optional `item {index, count}`, `kind` (`agent` | `extension` | `fork` | `code`), `question` (free text, unbounded), optional `options[]` (free strings), `multiSelect`, `allowCustom`, `canDecide`, `default`, and `context` (`values`, `changes[]`, `upstream`, `payload`, `text`).
  - Since 0.14 it also carries the effective `timeoutS` (including the `flows.askTimeoutS` default of 3600 s; `0` disables) and `expiresAt` (epoch ms on the pi host).
  - There is no short or title field.
- `flow:answer`: `{ question_id, stepId, agent, kind, via, answer?, notes?, decide? }`, with `via` one of `reply` | `timeout` | `cancel`.
  - `answer` is the default on a timeout and is omitted with `decide`.
  - Before 0.14 only `via` is sent.
  - The resume-time orphan answer is `{ question_id, via: "cancel", runId }`, with no `stepId`.
- Both channels are persisted as `flow-event` records (`flow_question`, `flow_answer`; `flow-persist.ts` `FLOW_EVENT_NAME_MAP`). `flow:ask-session-result` and `flow:reply-result` are not persisted.
- `flow:ask-session { question_id?, requestId? }` → `FlowManager.askSession`:
  - posts one visible `flow:ask` custom message per matching open question, as `followUp` + `triggerTurn`, with no dedupe;
  - answers `flow:ask-session-result { posted: string[], requestId? }`;
  - the terminal equivalent is `/flows:ask-session`.
- `flow:reply` → `flow:reply-result` exists; not used here (follow-up).
- Attachment:
  - Only attached runs (`flow:run` with `notifyParent: true`) ask; detached runs take their fallbacks.
  - 0.13+ posts nothing into the session by itself. 0.11–0.12 attached runs pushed `flow:mail` follow-ups automatically.
  - `flow:flow-started` carries no attached flag.
- AUTO is gone (0.12).

Today the dashboard:
- registers `FlowQuestionAdapter` (`packages/flows-plugin/src/bridge/index.ts:39,64`);
- renders PromptBus prompts in `FlowQuestionsSection` (`client/FlowDashboard.tsx:475,508,552`);
- draws the AUTO button (`FlowDashboard.tsx:437`, wired at `:872,941`) and relays `flow.toggle-autonomous` (`server/flow-control.ts:23,124`);
- forwards `flow:autonomous-mode-changed` (`bridge/flow-event-forward.ts:48`), folds it (`flow-reducer.ts:731`) and stores `autonomousMode` (`types.ts:106`, `flow-reducer.ts:378`, `client/flow-idle-state.ts:179`);
- sends `flow:run` without `notifyParent`. The callers are the panel dialogs (`FlowDashboard.tsx:961`, `useFlowActions.tsx:105`, `render-actions.ts:69`) and the REST route.
- returns early on a rejected `flow_complete` (`flow-reducer.ts:686`) and freezes per-step events after a terminal status (`FROZEN_AFTER_TERMINAL`, `flow-reducer.ts:288,322`);
- routes item events by `data.itemIndex` (`flow-reducer.ts:30,119`);
- fills `headerRight` with the loop badge, else the re-run badge, else the kind badge (`client/FlowAgentCard.tsx:86-94`);
- renders a separate mobile collapsed bar (`FlowDashboard.tsx:293-305`);
- colours graph kind icons with `accent ?? style.text` (`client/FlowGraph.tsx:752`) and uses `#a855f7` for loop edges and their markers (`FlowGraph.tsx:543,570,585`);
- defines purple theme tokens `--accent-purple`, `--accent-purple-text` and `--tint-purple-*` (`packages/client/src/index.css:117,121,194`).

## Goals / Non-Goals

**Goals:**
- live and full-replay runs show the same question state when nothing was dropped;
- the asking step is unmistakable without new graph nodes;
- a person can hand a question to the session's model in one click, at most once per page and per 30 s;
- a run parked on questions reads as waiting everywhere its status shows;
- removed paths leave no dead code or stale docs.

**Non-Goals:**
- answering on the card (`flow:reply`, mock option B);
- a run-wide run-context section (`flow:context`). A question's own context block is in scope.
- a waiting state on the session card's main status dot (the FLOWS subcard badge is in scope);
- an "asks this session" or "needs parent" chip;
- windowed-replay fidelity for questions whose `flow_question` lies before the window;
- a confirmation step before Ask session;
- any pi-flows change.

## Decisions

### D1 - Question state lives in the run's `FlowState`, keyed by `question_id`

`FlowState.questions: Record<string, FlowQuestionState>` starts empty at `flow_started`.

- `flow_question`:
  - stores the payload fields the UI uses, with no receive time;
  - is ignored when `question_id` is not a string, when the question is already known and closed, or when both `runId`s are present and differ.
- `flow_answer`:
  - sets `closed = { via, answer?, notes?, decide? }` only on an open question (first close wins);
  - ignores malformed and unknown ids, so the `{}` contract test in `flow-reducer-bridge-contract.test.ts` stays green.
- `flow_complete` closes leftover open entries as `cancel`. This runs after the rejected-start return at `flow-reducer.ts:686`, so a refused second start never touches the running run.
- `flow_question` and `flow_answer` join `FROZEN_AFTER_TERMINAL`, so nothing changes after the run ends.

Countdowns read `expiresAt`, so live and replay hold the same values.

Pure helpers (unit-tested):
- `openQuestionsFor(state, stepId, itemIndex?)` and `questionHistoryFor(...)`. These map `item.index` onto the item routing, so an item question lands on the item card. A group node asks when any item asks.
- `nearestExpiry(state)`.
- `formatRemaining(expiresAt, now)` → `<1m`, `Nm`, `Nh Mm`, `Nd Nh` or `due`.
- `closeLine(q)`: the spec table, including `answered` and `timed out` without text; `notes` is used as the tooltip.
- `waitingState(state)` → `waiting` | `mixed` | `null`:
  - the unit is a running card (agent, or fan-out item; a group counts through its items);
  - with no open question the result is `null`;
  - waiting means every running card has an open question, otherwise mixed;
  - it also returns the number of waiting cards.

Alternative rejected: a session-level question store outside `FlowState`. It splits replay identity.

### D2 - Forwarding

- `flow:question` and `flow:answer` are `stream` keyed `stepId`. They share each step's retention bucket, so a question stays in order with its step's events across a reconnect, and no key is spent per question.
- The bucket is bounded (`stream-forward-buffer.ts`: ≤ 2000 messages and ≤ 2 MiB per key, oldest dropped). A very chatty step during a long disconnect can evict its question or answer. Live then differs from replay until the next reload; that is why parity is scoped to "nothing dropped".
- The keyless orphan answer is refused whenever the retention buffer is non-empty (`plugin-event-forward-registry.ts:215-224`). D1's run-end close covers it live, and the persisted record covers replay.
- `flow:ask-session-result` is `live` (→ `flow_ask_session_result`).

### D3 - Asking style in the graph

`FlowGraphStep.asking?: boolean` is set by `flowStateToGraphSteps`, including on a group step when any item asks.
- The node uses an asking colour set: a purple border (the mock uses `#a855f7`, the same hue as loop edges), a dark purple fill and a lighter purple label.
- The kind icon is replaced by a purple `mdiHelpCircleOutline`; this overrides `accent ?? style.text` (`FlowGraph.tsx:752`) for asking nodes only.
- The node is told apart from a loop edge by its filled body and the `?` icon.
- The accent stripe and running animation stay.
- Contrast is checked for WCAG AA in dark and light themes.

### D4 - Question block in `FlowAgentCard`

- **Border:** `AgentCardShell` gains an optional `accent: "question"` prop. It replaces the status border with the purple accent; selection still wins (`agent-card` delta).
- **Badge:** a `question` badge renders before the existing `headerRight` content, so the loop, re-run and kind badges stay.
- **New `FlowQuestionBlock`**, styled like `ui:log-block` (a separate component, because the primitive takes log text):
  - Header: `QUESTION · <remaining>` and a chevron.
  - Collapsed body: the question in `line-clamp-2` with the full text in `title`. Options are inline when there are 1–4 of ≤ 16 characters, else `N options`, else `free answer` (empty arrays included).
  - Expanded body: full text and numbered options in `max-h-32` with scrolling, then a Context section, collapsed by default with a `N values · N files · N upstream` summary, rendered as React text nodes.
  - Footer: the note `unread`, `sent` or `no confirmation`, and **Ask session** (disabled while pending or when sent).
- The action row (code handler, source, Details) is unchanged.
- A `Questions (n)` history follows, with `closeLine` and `notes` as the tooltip.
- **Colours** come from theme tokens (`--accent-purple-text`, `--tint-purple-*`, or `tint-action-purple` for the button), not raw palette classes, so `scripts/theme-token-guard.mjs` does not grow.

### D5 - Ask session

**Server.** New action `flow.ask-session`:
- `questionId` is required and `requestId` optional, each a string of 1–64 characters `[A-Za-z0-9_-]`; anything else is rejected.
- It emits `flow:ask-session { question_id, requestId? }`.
- A per-process throttle map (≤ 1000 entries, entries expire after 30 s, oldest dropped) lets the same `(sessionId, questionId)` through once per 30 s. This bounds model turns on the WS path, which has no route rate limit.
- A throttled request is dropped quietly: info log, not counted as a rejected action, and `429 throttled` on REST.
- The WS path discards `runFlowControl` results (`server/index.ts:197-199`), so the client never learns of a rejection; it relies on its own guards and on `flow_ask_session_result`.
- `flow:ask-session` is added to the manifest `emits`, and the REST route accepts `questionId` / `requestId`.
- Same ACP guard and operate authority as the other actions.

**Client.** A new module `client/ask-session-store.ts` is a per-session external store read with `useSyncExternalStore`. `FlowsSessionStateContext` stays a pure reducer, and the panel, the cards and the FLOWS badge sit in different trees. Per session it holds:
- `requests: Map<requestId, { questionId, at }>`, kept 60 s;
- `sent: Set<questionId>`.

`requestId` is `a-` plus 12 random `[a-z0-9]`. A click:
1. records the request;
2. sends the action;
3. disables the button.

Then:
- a `flow_ask_session_result` whose `requestId` is still known adds the matching `posted` ids to `sent`, so a late result within 60 s still counts;
- with no result after 5 s the note reads `no confirmation`, and the button re-enables 30 s after the click (matching the server throttle);
- `posted` without the id leaves the question as it is until its `flow_answer`.

Housekeeping:
- entries of closed questions are pruned as their `flow_answer` folds;
- a session's entries are dropped when its run ends;
- timers are cleared on prune.

The header and FLOWS badge buttons send one request per open question not in `sent` and not pending, and are disabled when none is left. pi-flows queues the follow-ups, so N questions may start N turns.

Alternative rejected: a home-made `send_prompt`. pi-flows owns the `flow:ask` format and the delivery mode.

### D6 - Where the signals live

- **Expanded panel header:** the waiting status only.
- **Agent cards header:** the purple pill `? N question(s) · <nearest>` after the done / running / failed pills. It is visible while the section is collapsed. The count is in an `aria-live="polite"` span; the time is outside it.
- **Collapsed header:** the pill plus **Ask session**.
- **Mobile collapsed bar:** `waiting for answer` plus the pill. Ask session appears once the bar is expanded.
- **Waiting header:** a static purple `?` replaces the spinner, plus `· waiting for answer`. Mixed keeps the spinner and adds `· N waiting for answer`.
- **`FlowActivityBadge`** (via `SessionFlowActions`):
  - waiting: purple `?`, `· waiting`, the nearest time;
  - mixed: spinner, counts and a purple `?N`;
  - **Ask session** goes before Abort.
- **Clock:** a new flows-plugin hook `useMinuteClock(active)` (30 s interval, only while an open question has `expiresAt`) runs once per panel or badge and is passed down. The core `useNow` (`packages/client/src/lib/time/use-now.ts`, 1 s tick) is not used: plugins do not import the app shell. `formatRemaining` floors to whole minutes.

### D7 - Run attaches

The server's `flow.run` relay adds `notifyParent: true`, so every `flow.run` caller starts attached runs: the panel dialogs, the session-card action list (`render-actions.ts:67-71`) and the REST route. Automations (`automation-actions.ts`, their own `flow:run`) stay detached.
- With 0.13+, attaching posts nothing into the session by itself.
- With 0.11–0.12, attached runs push `flow:mail` follow-ups (see Risks).
- An attached run's step can now wait up to `flows.askTimeoutS` for an answer, where a detached run would take its fallback at once. The waiting state and Ask session make that visible and actionable.
- The e2e fixture flows set `ask: false`, so their agent and fork steps never ask. Code steps have no ask switch, and no fixture code node calls `ctx.parent.ask`.

### D8 - Removal

Deleted:
- the adapter and its registration (the bridge entry itself stays: the `flow-question-routing` ADDED requirement);
- `FlowQuestionCard.tsx`, `FlowQuestionTranscriptPill.tsx` and `FlowQuestionsSection` (and orphaned imports);
- the `flow-question` `registerPromptComponent` call;
- the AUTO button and `onToggleAutonomous`;
- `flow.toggle-autonomous` and its emit;
- the `flow:autonomous-mode-changed` forward and its fold;
- `autonomousMode`, `lastAutonomousMode` and the idle default;
- the `toggleAutonomousMode` strings;
- `/dashboard:flow-auto` and the `toggle_autonomous` bus-script entry, with their skill / API / slash-command doc lines in both skill copies;
- (not deleted) `extension/src/role-manager.ts` preserves every unknown `providers.json` key generically. `dashboard-roles-ownership` keeps requiring `autonomousMode` to be preserved, so only its comments (`:15`, `:96`) are reworded;
- the baseline entries for deleted files.

The generic PromptBus seams stay. Non-normative `flow-question` examples in `ask-user-card-indicator` and the "Auto toggle" icon line in `mdi-icon-system` are reworded in the docs task. Purpose lines of `flow-controls` / `flow-event-bridge` are corrected at archive.

## Risks / Trade-offs

- **Older pi-flows.** There is no runtime version gate; the 0.14 floor is documented in the recommended-extension entry and Docker pins 0.14.0.
  - 0.11–0.13: questions show without a countdown, close lines lack answer text (`answered`, `timed out`, `cancelled`), and Ask session reads `no confirmation`.
  - 0.11–0.12 also auto-post `flow:mail` follow-ups for attached runs, so a dashboard-started run wakes the model per question and at run end.
  - 0.10–0.11 lose a working AUTO toggle.
- **One-hour park.** Steps of every dashboard-started run (panel, action list, REST) now wait up to `askTimeoutS` (default 3600 s) instead of falling back at once. Mitigated by the waiting state, the countdown and Ask session.
- **Duplicates across reloads.** `sent` is page-scoped, so after a reload a question already posted can be posted again by a new click (the server throttle covers 30 s). Accepted.
- **Agent-authored text to the model.** Ask session posts flow-agent text into a turn. The person triggers it on a question from their own project's flow, and the full text is one chevron away. The model would read the same text through `flow_control` anyway. No confirmation step (non-goal).
- **Who answered.** `flow:answer` does not say; the close line says `answered: X`.
- **Clock skew.** `expiresAt` is the pi host's clock and the countdown uses the browser's, so a remote pi with skew shows a shifted time. `due` covers the end.
- **Eviction.** A dropped event makes live differ from replay until reload (D2).
- **Contrast.** Purple must reach AA in both themes. Adjust the fill, never drop the icon.
- **Stale `autonomousMode`** in old persisted `flow_started` records is ignored. Old `flow_autonomous_changed` records fall through as unknown.

## Migration Plan

Ship in one release with the pi-flows 0.14 floor. No persisted dashboard data changes, and old sessions replay. Rollback is a revert of the flows plugin, the `AgentCardShell` prop, and the skill and doc edits.

## Open Questions

- Follow-up: answer on the card with `flow:reply` (mock option B).
- Follow-up: a waiting dot in the session list.
