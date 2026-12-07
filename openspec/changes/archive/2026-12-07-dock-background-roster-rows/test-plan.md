# Test Plan — dock-background-roster-rows

Stage: design   Generated: 2026-12-07

Phone width = viewport below Tailwind `md` (768 px), tested at 375 px; wide = 1280 px. L1 = vitest + jsdom in `packages/subagents-plugin` (harness: `src/client/__tests__/SubagentDockGroup.test.tsx`, plugin state through `PluginContextProvider.useSessionPluginState`). L3 = Playwright `tests/e2e/*.spec.ts` against the docker harness (port from `.pi-test-harness.json`).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | bsd: rows keep content — Running | EP (state=running) | L1 | automated | bg subagent a1 `running`, `backgroundId: "bg-c07e5d"`, type `docs-writer`, task "Write docs", live block text "tick" , `stoppable: true`, `runStartedAt = now-180s` | render `BackgroundSubagentDockGroup` mode `rows` | one `background-dock-row[data-state=running]` holding a compact `roster-row` with title `docs-writer`, `[data-roster-id]` text `bg-c07e5d`, pill text `Running`, detail `Write docs · tick`, Open href `/session/<sid>/subagent/a1`; elapsed text `3m 00s` (host format); button text `Stop`, name `Stop subagent docs-writer`; no text matching `· \d+ steps?` |
| E2 | bsd: Queued row; acr: stated disabled reason | EP (state=queued) | L1 | automated | bg subagent e1 `running` with `queuePosition: 1`, no `slotGrantedAt`, `startedAt` set, `stoppable: true`, type `Explore` | render rows | pill `Queued`; detail `… · #1 in queue`; Open is a disabled button titled `Waiting for a slot`, aria-label `Open subagent Explore: Waiting for a slot`; no elapsed node; button text `Stop`, name `Remove subagent Explore from queue` |
| E3 | bsd: Not-yet-started without a queue position | BVA (queuePosition absent vs 1) | L1 | automated | bg subagent `created`, no `queuePosition` | render rows | detail ends `· pending`; no elapsed node; Open disabled titled `Waiting for a slot` |
| E4 | bsd: Asking row | EP (state=asking) | L1 | automated | bg subagent `running`, `asking: { questionId: "q-2", question: "Include tests/fixtures in scope?" }`, `backgroundId` set | render rows | full (non-compact) `roster-row` with pill `Asking`, callout header `Asks the parent · q-2`, `[data-roster-question]` text equals the question; elapsed + Stop rendered after the roster row inside the same `background-dock-row` |
| E5 | bsd: Question text not yet known | state-transition (asking w/o text → text) | L1 | automated | bg subagent with `asking: { questionId: "q-2" }` (no text) | render; then rerender with `asking.question` set | first render: callout header present, no `[data-roster-question]`, no question toggle; second render: `[data-roster-question]` shows the text |
| E6 | bsd: Background id not yet linked | state-transition (unlinked → linked) | L1 | automated | running bg subagent without `backgroundId` | render; rerender with `backgroundId: "bg-1"` | first: no `[data-roster-id]` in the row, row still rendered; second: `[data-roster-id]` text `bg-1` |
| E7 | bsd: Stop gating; composer-dock Stop names | decision table (state queued/running/asking × stoppable true/false) | L1 | automated | 6 subagents, one per combination | render rows | Stop button present iff `stoppable === true` (3 rows); its name is `Remove subagent <n> from queue` for queued, `Stop subagent <n>` otherwise; no row renders a Stop when `stoppable` is false |
| E8 | acr: Open rule (ambiguous bg id) | decision table (bg id unique / shared) | L1 | automated | running bg subagents a1 and a2 both with `backgroundId: "bg-99"` | render rows | each row's Open is a disabled button titled `Not loaded in this view` (shared id); with unique ids Open is a link to the row's own agent |
| E9 | acr: stated reason does not change chat cards | EP (reason set / unset) | L1 | automated | `RosterRow` with `openAgentId: "a1"` + `openDisabledReason: "Waiting for a slot"`; and an `AgentControlRenderer` wait result for an agent missing from state | render both | first: Open disabled, title `Waiting for a slot` though `openAgentId` is set; second: Open disabled titled `Not loaded in this view` (existing chat-card tests unchanged) |
| E10 | dss: own-grammar row keeps the target floor | pin | L1 | automated | `DOCK_ACTION_TARGETS` in the plugin; `ACTION_TARGETS` array literal in `packages/dashboard-plugin-runtime/src/ComposerDockRow.tsx` | read both sources; render a background row | extracted quoted strings equal (order-insensitive); every `background-dock-row` class list contains each target class; mutating one copied string makes the pin assertion fail |
| E11 | bsd: elapsed format matches host rows | BVA (0, 59 999, 60 000, 3 599 999, 3 600 000 ms) | L1 | automated | plugin elapsed formatter and host `formatElapsed` (source-pinned) | format the 5 values | plugin output equals the host output for each value; pin test fails when the copied body diverges |
| E12 | dss: Process group contributions report a summary (unchanged) | BVA (count 0 / 1 / 3) | L1 | automated | 0, 1, 3 live bg subagents | render mode `summary` | `reportSummary` called with `null`, `{count:1,noun:"background subagent"}`, `{count:3,noun:"background subagents"}`; no DOM rendered |
| E13 | bsd: Foreground rows unchanged | EP (fg + bg) | L1 | automated | one foreground running subagent (type `general-purpose`, 2 entries) + one bg running | render both claims rows | foreground row is a `composer-dock-row` with meta `general-purpose · 2 steps` and Stop/Open as before; background row is a `background-dock-row` |
| E14 | bsd: asking row stays at the top (wide) | ordering | L1 | automated | 3 running + 1 asking bg subagents | render rows | first child of the background group is `[data-testid=background-asking-pinned]` containing the asking `background-dock-row`; its class list contains `md:sticky`, `md:top-0`, `md:z-[1]`, `bg-[var(--bg-secondary)]` and not bare `sticky` |
| E15 | bsd ADDED phone rules (class contract); acr unchanged | EP (hooks present / targeted) | L1 | automated | one running + one asking bg subagent; one chat-card `RosterRow` | render | `RosterRow` exposes `data-roster-id`, `data-roster-title`, `data-roster-question`; dock row wrapper class list contains `max-md:[&_[data-roster-id]]:hidden` and the three `[&_[data-roster-title]]:` truncation utilities; the chat-card row's own class lists are byte-identical to before the change |
| E16 | i18n completeness | pin | L1 | automated | `i18n.ts` locales zh-CN, hu; `client/DockRosterRow.tsx` + `client/SubagentDockGroup.tsx` | run the extended completeness test | every `t("dock…")` key in both modules and `rowOpenDisabledReason` occurs once per locale; deleting one locale entry fails the test |
| E17 | bsd: same grammar in chat and dock (rewritten #E32) | EP | L1 | automated | bg subagent linked `bg-3f9a21`, type `code-reviewer`, running; an `AgentControl` wait result listing it as running | render dock rows and the chat card | both rows show title `code-reviewer`, id text `bg-3f9a21` and pill `Running` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | bsd ADDED: toggle lifecycle | state-transition (no-overflow / overflow-collapsed / expanded) | L1 | automated | asking row at phone width (matchMedia stubbed), question node `scrollHeight`/`clientHeight` stubbed | (a) 20/40 (fits); (b) 80/40 (overflows); click toggle; click again; (c) change question text while collapsed with 80/40 | (a) no toggle; (b) toggle `Show full question`, `aria-expanded=false`, wrapper has clamp class; after click: `Show less`, `aria-expanded=true`, no clamp class, toggle still present; after second click: back to collapsed with clamp; (c) re-measured: toggle appears without a resize event |
| F2 | bsd: retargeted desktop flows (`background-subagents.spec.ts`) | state-transition (spawn → run → stop/finish) | L3 | automated | faux background child + foreground child | spawn, open, stop, finish per existing cases | `dockRow` finds fg via `composer-dock-row` and bg via `background-dock-row`; fg/bg order `H:Subagent, fg, H:Background subagent, bg`; bg row contains the streamed text; Open navigates to `/session/<sid>/subagent/<aid>`; Stop by `/^Stop subagent /` removes the row; finished row leaves the lane |
| F3 | subagent-stop-control: stop feedback (`subagent-queue-stop.spec.ts`) | state-transition | L3 | automated | queued faux background child | activate Stop | `background-dock-row-stop-feedback` reads `Stopping…`, then the row leaves the lane |
| F4 | bsd: windowed replay keeps identity (`subagent-windowed-replay-carry.spec.ts`) | convergence | L3 | automated | bg subagent created before the replay window | open session with windowed replay | one `background-dock-row` with TYPE and TASK, no `unknown` |
| F5 | bsd ADDED: phone running row | geometry | L3 | automated | 375×812 viewport; one running bg subagent with linked `bg-` id | expand Processes lane | row contains no element `[data-roster-id]` that is visible; Stop's bounding box does not intersect the Running pill's box; Open and Stop boxes each ≥ 44×44 px |
| F6 | bsd ADDED: phone asking row + unpinned | geometry + state-transition | L3 | automated | 375×812; 1 asking bg subagent with a question rendering > 2 lines + 2 running | expand lane; read; click toggle twice; scroll lane to bottom | question box height ≤ 2 × line-height before toggle; toggle text `Show full question` → `Show less` (height grows) → `Show full question`; asking wrapper computed `position` is `static`; after scrolling both running rows are within the lane's visible box |
| F7 | bsd ADDED: long name ellipsis, Open reachable | BVA (name width > line) | L3 | automated | 375×812 and 800×900; running bg subagent with a 60-char display name | expand lane | title `scrollWidth > clientWidth` and computed `text-overflow` is `ellipsis`; Open box fully inside the lane box and clickable (navigates) |
| F8 | bsd: wide screen pinning + no toggle | state-transition (scroll) | L3 | automated | 1280×900; 1 asking (3+ line question) + 7 running bg subagents (existing `:257-259` case retargeted) | scroll the lane | asking `background-dock-row` stays within the lane's top edge while scrolling; no `Show full question` button exists; whole question visible (no clamp) |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | subagent-stop-control: stop feedback states (retargeted `#F1/#F2/#X1`) | fault-injection (stop rejected / pending) | L1 | automated | `requestSubagentStop` resolves `pending`, then a rejection result | click Stop on a running bg row | `background-dock-row-stop-feedback` shows the `stopMeta` text for pending, then for the rejection; Stop disabled while pending |
| X2 | bsd ADDED: toggle without `ResizeObserver` | fault-injection (API absent) | L1 | automated | `globalThis.ResizeObserver` undefined | render an asking row at phone width with overflow stubbed 80/40 | render does not throw; toggle still appears (measured on question-text effect) |

### Manual

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| M1 | visual contract (accepted mock frames 1–2) | visual/subjective | — | manual-only | live dock with running, queued and asking background agents, desktop and phone, Base dark + light | compare with mock frames 1–2 | [judgment: matches the accepted mock's look — no automatable observable] |

---

## Coverage summary

- Requirements covered: 8/8 (bsd rows-content, bsd asking-pinned, bsd ADDED phone, acr Open rule, dss own-grammar floor, plus unchanged guards: dss summary, composer-dock Stop names, subagent-stop-control feedback)
- Scenarios by class: edge 17 · perf 0 · frontend 8 · error 2 · manual 1
- Scenarios by level: L1 20 · L2 0 · L3 7
- Scenarios by disposition: automated 27 · manual-only 1

## New infra needed

- none (F5–F8 extend `tests/e2e/background-subagents.spec.ts`; viewport changes via `page.setViewportSize`).
