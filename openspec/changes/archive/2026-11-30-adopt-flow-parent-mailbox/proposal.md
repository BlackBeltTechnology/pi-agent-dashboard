# Proposal

## Why

pi-flows 0.11–0.14 moved flow questions off PromptBus and onto a parent mailbox. A step in an attached run asks with `flow:question`, and the question stays open until someone replies or it times out. 0.13 stopped posting anything into the session automatically. 0.14 added the person-side API:
- `flow:ask-session`: post open questions into the session so its model answers;
- `flow:reply`: answer directly;
- an effective `timeoutS` / `expiresAt` on every question;
- `answer` / `notes` / `decide` on `flow:answer`.

pi-flows 0.12 also removed AUTO.

The dashboard still waits for PromptBus flow prompts that never arrive, and its AUTO button emits an event nobody hears. A step parked on a question looks "running", and nothing tells anyone that a question waits. The panel's Run starts detached runs, which never ask, and which `parent: required` flows refuse.

## What Changes

- The flows plugin forwards `flow:question`, `flow:answer` and `flow:ask-session-result`. The reducer tracks each run's questions, with live and replayed runs folding the same way.
- **Asking is a state of the existing step, not a new node.** The asking step's graph node turns purple with a `?` icon. Its agent card gets a purple border, a `question` badge and a Question block styled like the Program log block:
  - header: `QUESTION` and a countdown;
  - body: two-line clamp; options inline only when short, else `N options`; the chevron shows the full text, options and context;
  - footer: an **Ask session** button.
- **Ask session** sends the new `flow.ask-session` action with a `requestId`. The server validates it, throttles repeats, and emits `flow:ask-session`. pi-flows posts the question into the session as a follow-up message.
  - Nothing is posted without a click.
  - The card shows **Sent** once pi-flows confirms the post, and `no confirmation` when nothing answers (for example pi-flows before 0.14).
- Closed questions move to the card's history with what happened: `answered: REST`, `timed out, took default: rework`, `sent to the fork decider`, `cancelled`.
- The question count lives in the Agent cards line (`? 1 question · 58m`), not the expanded panel header. Remaining times tick every 30 s.
- A completed or collapsed panel no longer keeps a pending flow-question card answerable. Leftover questions close as cancelled when the run ends.
- **Whole-flow waiting state.** When every running step waits on a question, the panel header and the session card's FLOWS badge show a static purple `?` and "waiting" instead of the spinner. Mixed runs keep the spinner and add a waiting count. The collapsed header and the FLOWS badge carry the question pill and **Ask session**.
- `flow.run` sends `notifyParent: true`, so dashboard-started runs (panel, session-card action list, REST) are attached: they can ask, and `parent: required` flows start. Automations stay detached.
- **BREAKING (plugin surface):** removes the PromptBus flow-question path: `FlowQuestionAdapter`, the `flow-question` prompt component, `FlowQuestionCard`, `FlowQuestionTranscriptPill` and `FlowQuestionsSection`.
- **BREAKING (plugin surface):** removes AUTO:
  - the header toggle;
  - the `flow.toggle-autonomous` action, including the `/dashboard:flow-auto` command and its skill and API docs;
  - the `flow:autonomous-mode-changed` forward;
  - `autonomousMode` in flow state;
  - the idle panel's autonomous default.
- The Docker image and the recommended-extension entry move to pi-flows 0.14.0. The entry lists `flow_run` and `flow_control`.

Mockup: `mockups/2026-11-27-flow-question-nodes` (in this change), accepted by the user.
- **All 12 frames are the accepted design:** asking nodes per kind (1–4), agent cards in every state (5), the expanded Question block with context (6), the not-started panel without AUTO (7), the collapsed waiting panel (8), phone (9), the Ask session sequence (10), the whole-flow waiting state with the FLOWS badge (11) and long questions with button placement (12).
- Exploration frames (answer-on-card, fork fallback words, run context, the `parent: required` badge, the alternative Run-attach options) were removed from the mock.

Out of scope:
- answering on the card with `flow:reply` (mock option B; a follow-up);
- `flow:context` / run-context display;
- a waiting state on the session card's main status dot (the FLOWS badge is in scope);
- any change to pi-flows.

## Capabilities

### New Capabilities
- `flow-parent-questions`: how the dashboard tracks and shows questions a flow step asks its parent session:
  - the forwarded channels;
  - the purple asking step in the graph;
  - the Question block, Ask session and history on the agent card;
  - the Agent cards question pill;
  - the whole-flow waiting state.

### Modified Capabilities
- `flow-question-routing`: the flows-specific PromptBus routing is removed. Adapter priority and widget-bar chat suppression stay. The flows bridge entry stays, without an adapter (new requirement).
- `flow-controls`: the Autonomous mode toggle requirement is removed.
- `flow-pre-run-attach`: the not-started panel has no autonomous toggle, and Run starts an attached run.
- `flows-plugin`:
  - six flow actions (adds `flow.ask-session`, drops `flow.toggle-autonomous`);
  - `flow.run` carries `notifyParent: true`;
  - the REST route accepts `questionId`;
  - the manifest emits `flow:ask-session` and not `flow:toggle-autonomous`.
- `flow-event-bridge`: the declaration adds `flow:question`, `flow:answer` and `flow:ask-session-result`, and drops `flow:autonomous-mode-changed`.
- `flow-summary-view`: a completed panel keeps questions in card history; no step stays in the asking style.
- `flows-running-status-pill`: the FLOWS badge gets the waiting and mixed variants and **Ask session**.
- `agent-card`: the card shell takes a question border accent that replaces the status accent.

## Impact

- `packages/flows-plugin/src/bridge/`: `flow-event-forward.ts` declaration. Delete `flow-question-adapter.ts` and its registration in `index.ts`.
- `packages/flows-plugin/src/`: `types.ts` and `flow-reducer.ts` gain question state and lose `autonomousMode`. New pure helpers for open questions, history, close lines and the waiting state.
- `packages/flows-plugin/src/client/`:
  - `FlowGraph` asking style;
  - `FlowAgentCard` Question block and history;
  - `FlowStepCards` item routing;
  - `FlowDashboard` Agent cards pill, waiting header and collapsed Ask session;
  - `FlowActivityBadge` / `SessionFlowActions` waiting variants;
  - removal of `FlowQuestionCard.tsx`, `FlowQuestionTranscriptPill.tsx`, `FlowQuestionsSection` and the AUTO button;
  - `FlowsSessionStateContext` drops `lastAutonomousMode`, and `flow-idle-state.ts` drops the autonomous default;
  - `index.tsx` drops the `flow-question` component, and `i18n.ts` gets new strings and loses `toggleAutonomousMode`.
- `packages/flows-plugin/src/server/flow-control.ts` and the `package.json` manifest `emits`: add `flow.ask-session` (with a throttle), drop `flow.toggle-autonomous`, and add `notifyParent: true` to `flow.run`.
- `packages/client-utils/src/AgentCardShell.tsx`: optional question accent.
- Generated or recorded files: `packages/client/src/generated/plugin-registry.tsx`, `scripts/theme-token-baseline.json`, `scripts/settings-kit-baseline.json`, and the `prompt-component-registry.ts` docstring.
- Skills and docs:
  - `packages/extension/.pi/skills/pi-dashboard/` (`commands/dashboard-flow-auto.md`, `scripts/dashboard-bus.ts`, `SKILL.md`, `references/api-reference*.md`);
  - `packages/claude-plugin/skills/pi-dashboard-control/references/`;
  - `packages/extension/.pi/skills/AGENTS.md`;
  - `docs/architecture.md` and `docs/qa/distilled-current-test-cases*.md`.
- `packages/shared/src/recommended-extensions.ts`, `docker/Dockerfile` (`PI_FLOWS_VERSION=0.14.0`), and the e2e flow fixtures under `docker/fixtures/sample-git/.pi/flows/` (set `ask: false` so their agent and fork steps never ask; they are pinned to 0.10 today), then a re-run against 0.14.
- Requires pi-flows 0.14.0 or later.
  - With 0.11–0.13, questions show without a countdown, close lines lack answer text, and Ask session reads `no confirmation`.
  - With 0.11–0.12, attached runs also auto-post `flow:mail` into the session.
  - Before 0.11, flow prompts fall back to the default PromptBus adapter and render in chat, and 0.10–0.11 lose a working AUTO toggle.
  - The e2e fixture flows set `ask: false`.

## Discipline Skills

- `doubt-driven-review`: removes a plugin-visible prompt component and a plugin action (public plugin surface), adds a relayed bus event, and moves the version floor to pi-flows 0.14.
- `security-hardening`: `flow.ask-session` relays client-supplied `questionId` / `requestId` into a pi session and can trigger model turns (validation, throttle, operate authority).
- `performance-optimization`: one 30 s clock per panel or badge for countdowns. No per-card timers, no 1 s ticks.
- `systematic-debugging`: only if live and replayed question state diverge during implementation.
