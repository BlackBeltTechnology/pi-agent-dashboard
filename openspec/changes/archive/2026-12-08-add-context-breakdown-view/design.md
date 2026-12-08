## Context

- Header ring shows only `<pct>% · <used> of <window> tokens` — `packages/client/src/components/session/ContextRing.tsx` (`ContextRing` is a passive `role="meter"`; mobile `ContextRingButton` has an `absolute` popover). Ring renders nothing when `usage.tokens == null` (`contextPercent`).
- Context usage reaches the client via `turn_end` enrichment with `ctx.getContextUsage()` — `packages/extension/src/bridge-handlers/forwarders.ts:266-270` → `stats_update` (docs/architecture.md "Context Usage Tracking").
- pi `context_with_system` (pi docs `extensions.md:829-850`, available well before the bridge's `>=1.8.0` floor — CHANGELOG): fires before each LLM call after every `context` handler; `event.messages` is the full transcript **including the leading system message and mid-conversation prompt/tool patches**, provider-independent.
- pi-ai `utils/transcript.d.ts`: `getCurrentSystemMessage(messages)` replays every system message into one (content + current named `sections` + resolved tools); `getCurrentSystemPrompt(messages)` renders the text; `getCurrentTools(messages)` resolves tools after every `toolsAdded`/`toolsRemoved` delta. `SystemMessage.sections` is `Record<string, string | null>` (pi-ai `types.d.ts:377-391`).
- pi names its sections `preamble`, `tools`, `rules`, `docs`, `addendum`, `project_context`, `skills`, `cwd` (`pi-coding-agent/dist/core/system-prompt.js:79-109`); extensions add more via `before_agent_start` sections (e.g. the bridge's dashboard session context — `agent-session-context-injection`).
- Context files are rendered unescaped inside `project_context` (`system-prompt.js:28`); skills XML-escaped inside `skills` (`dist/core/skills.js:300`). `before_agent_start` `event.systemPromptOptions` carries the loaded `contextFiles` (path + content) and `skills` (pi docs §getSystemPromptOptions — same shape) — the authoritative item source.
- pi runs two projections **after** `context_with_system` (`dist/core/agent-session.js:251-252,1429-1465`): hidden-declaration stripping (`prepareLoadout`) and a `before_agent_start`-forced system prompt.
- `pi-gateway.ts:977-1026` auto-claims `msg.sessionId` on an unregistered socket; `:1041-1047` named-id gate; `/dashboard-connect` registers provisionally until `session_move_commit` (`:862-975`, `:1058-1063`).
- pi's own token estimator: `Math.ceil(chars / 4)` over system text, sections and `JSON.stringify(toolsAdded)` (`dist/core/compaction/compaction.js:201-240`).
- `pi.getAllTools()` → `sourceInfo.source` (`builtin`, `sdk`, an npm/git/local spec) — pi docs `extensions.md` §getAllTools.
- Bridge→server top-level message precedent: `UsageRecordedMessage` — `packages/shared/src/protocol.ts:491`, `packages/server/src/event-wiring.ts:1680`, `packages/shared/src/event-forward-declaration.ts:110`.
- Bridge frames are attributed by `msg.sessionId` in `packages/server/src/pi/pi-gateway.ts:1285-1290`; the socket's registered session is `currentSessionId` (`pi-gateway.ts:615`).
- Per-session side state precedent: `btwRelay`, replayed via `replayTo` at `browser-handlers/subscription-handler.ts:581` (inside `replayUiState`), `:1139`, `:1244`, `:1251`, `:1268`, `:1276`, and `packages/server/src/pairing/browser-gateway.ts` `replayStoreToSubscribers`; `btwRelay.forget` on session death at `event-wiring.ts:768`. Browser frames are classed by `frameClassOf` (`pairing/browser-gateway.ts:100-182`; unlisted → `transcript`, shed under back-pressure). `buildSnapshot` (`session/memory-session-manager.ts:36-45`) serializes `DashboardSession`.
- Overlap: `openspec/changes/add-prompt-snapshot-audit-trail` (proposal only) captures prompt + tool catalog **text** losslessly on `before_agent_start`. This change carries numbers only; no shared hash or link is promised.

## Goals / Non-Goals

**Goals:** live per-session "what fills the context" view — categories in the ring popover, per-item tables in a details drawer; numbers/names/paths only on the wire; negligible per-request cost; rare emission; provider-independent.

**Non-Goals:** item text; breakdown history; exact tokenization (labelled estimates); editing context from the UI; a Claude-Code-style "autocompact buffer" row; reflecting changes made after `context_with_system` — provider payload rewrites in `before_provider_request` (e.g. `claude-compat`), pi's hidden-declaration stripping (hidden tools are still counted), and a forced system prompt (sections still reported) (durable; cycle-4 finding).

## Decisions

### D1. Observe `context_with_system`, not `before_provider_request` (durable)
New `packages/extension/src/bridge-handlers/context-breakdown.ts` registers `context_with_system` and returns `undefined` (transcript unchanged). Spec deltas: `catch-all-event-forwarding` lists `context_with_system` among the control events handled specially (precedent: `cache_warming_decision`); `bridge-extension` excludes it from `event_forward`. Synchronous measure + non-awaited send; errors caught with a dedicated once-per-session log guard (`inst.safe` at `bridge.ts:964-977` logs every error).
*Why not `before_provider_request`* (the first draft; rejected after 3 review cycles): the wire payload differs per provider family (Anthropic, OpenAI chat, Responses/Codex with `additional_tools`/`tool_search_output` items, Google `config.*`, Bedrock `toolConfig`, `pi-messages` `context.*`), may be a continuation delta, renames tools under Anthropic OAuth, and is already rewritten by `claude-compat` (`packages/shared/src/dashboard-plugin/claude-compat.ts:148`). `context_with_system` + pi-ai's transcript helpers give one provider-neutral, patch-resolved view. 
*Why not `before_agent_start`:* once per run, misses per-request tool patches.

### D2. Measure from pi's current system message + prompt options
One `getCurrentSystemMessage(event.messages)` per event (it already resolves tools; `getCurrentSystemPrompt`/`getCurrentTools` would rescan the transcript — cycle-4 finding); rendered text via pi-ai `getSystemMessageText`; sections and tools from the result. Cost: one linear scan of message roles, plus O(baseline) stringify/hash. No system message → no breakdown. Context-file and skill **items** come from the latest `before_agent_start` `event.systemPromptOptions` (`contextFiles`, `skills`); before the first one (e.g. mid-run `/reload`) the lists are empty with zero counts while category sizes still come from sections (gap G7) — never from parsing prompt text, so quoted tags in an AGENTS.md cannot forge items or leak text through `path`, and XML-escaped skill names are not an issue. Pure helper `measureSystemMessage(...)` in `packages/extension/src/context-breakdown/measure.ts`; no new package dependency (`packages/context-budget` unchanged; depending on it would also need Electron bundle + publish-order changes).

### D3. Blocks and items
- Blocks: one `section` block per current section except `project_context` and `skills`; a `content` block only when `content` is non-empty (pi normally puts the base prompt in `preamble`); one `other` block = rendered − content − Σ sections (separators). Each block has `kind` (`content`/`section`/`other`) so an extension section named `other` cannot collide. Sections are disjoint → no nested double counting.
- Items: context file = content length; skill = name + description + filePath lengths; tool = `JSON.stringify(tool).length`. Categories: `project_context` / `skills` section lengths; tools = serialized array length, 0 when empty (pi's estimator omits empty `toolsAdded`). Category ≥ Σ items (wrappers, brackets) → `Overhead` ≥ 0.
- Sizes are JS string lengths (chars) — matches pi's `ceil(chars/4)`.

### D4. Tool provenance and path privacy
`kind`: `builtin` | `sdk` | `extension` | `unknown` from `pi.getAllTools()` by tool name (pi names — the transcript uses them; provider renaming happens later). `package` only for `npm:` specs (name, no version). Local paths / git URLs never sent. Context-file paths under `os.homedir()` sent as `~/…` with `/` separators; on win32 the prefix match is case-insensitive and `\` becomes `/` (gap G8).

### D5. Tokens on the client, from chars
Wire carries chars; client shows `≈ceil(chars/4)` with the ring's token formatter (exact `0` unprefixed). `chars.systemPrompt` = rendered − `project_context` − `skills` section lengths (non-negative by construction). With `baseline = Σ ceil(category/4)` and `used = max(contextUsage.tokens, baseline)`: Messages = `used − baseline`, Free = `max(0, window − used)`, shares/bar over `max(window, used)` — rows never exceed 100% even when the estimate beats real usage on early turns (cycle-4 finding). When tokens are null the ring — hence the popover — is not rendered. `Overhead` rows = `ceil((category − Σ items)/4)` ≥ 0; each row rounds independently, so a table can differ from its popover row by display rounding (accepted; `ceil` is not additive).

### D6. Emission and cache lifecycle
Baseline hash = SHA-1 of `rendered + "\0" + JSON(tools)` (`node:crypto`). Emit when it differs from the last sent for the current session, and on the first measured request after `session_start` / `model_select` (hash reset). `session_start` (incl. `/new`, `/fork`, `/resume`) discards the cached breakdown. Whenever the bridge's connection becomes the session's **registered** connection — after `session_register` on initial open / reconnect, or after a `/dashboard-connect` move commits (`bridge.ts:1834` rebinding; the provisional register at `:1790` is not yet registered server-side) — it re-sends the cached breakdown when its `sessionId` equals the current session.

### D7. Wire message
```ts
interface ContextBreakdownMessage {
  type: "context_breakdown"; sessionId: string;
  measuredAt: number;            // epoch ms
  model?: string;
  chars: { systemPrompt: number; tools: number; projectContext: number; skills: number };
  counts: { tools: number; contextFiles: number; skills: number };   // unfolded totals
  tools: { name: string; kind: "builtin" | "sdk" | "extension" | "unknown"; package?: string; chars: number; folded?: true }[];
  contextFiles: { path: string; chars: number; folded?: true }[];
  skills: { name: string; chars: number; folded?: true }[];
  systemBlocks: { label: string; kind: "content" | "section" | "other"; chars: number; folded?: true }[];
}
```
Bounds: strings ≤ 200 chars; lists ≤ 300 tools / 300 skills / 50 files / 50 blocks with a `(+N more)` fold; then, while `Buffer.byteLength(JSON)` > 64 KiB, fold the smallest entries of the longest list. Same UTF-8 byte unit on both ends. The fold entry is `(+N more)` with `folded: true` (tools: kind `unknown`); the client pins it last and `Show all (N)` counts received rows. Named categories are not in `systemBlocks`, and the `other` block is never folded.

### D8. Server: bind, validate, side map, every attach path
- `pi-gateway.ts`: handle `context_breakdown` **before** the auto-claim branch (`:977`): accept only when `currentSessionId` is set, `connections.get(currentSessionId) === ws` and `msg.sessionId === currentSessionId`; else drop — never auto-claims, never cross-writes, a displaced socket cannot overwrite (cycle-4 finding). Strict shape check (no unknown keys, strings ≤ 200 chars, lists within caps, sizes non-negative integers) + UTF-8 size ≤ 64 KiB, else drop the whole frame (gap G1).
- Latest per session in a `breakdownRelay` side map (`set` / `replayTo` / `forget`, same shape as `btwRelay`) — never on `DashboardSession`, so `buildSnapshot`/`sessions_snapshot` stay small. Forgotten on session death (beside `btwRelay.forget`, `event-wiring.ts:768`) and in `onRemoved` (`:409`).
- Delivery: to the browsers that receive the session's `stats_update`; `frameClassOf` classes `context_breakdown` as `state` keyed per session (not shed under back-pressure — cycle-4 finding); `breakdownRelay.replayTo` beside every `btwRelay?.replayTo` site.
- Not in the event store; not persisted. `ws-message-tiers.ts` covers browser→server only (its test pins that set) — no tier entry; audience = `stats_update`'s.

### D9. Client: popover + desktop drawer + mobile sheet
- Desktop `ContextRing` → `<button>` ≥ 32 px tall (header-owned control rule, `session-header` "one row of three zones"), accessible name `Context <pct>% used, <used> of <window> tokens — show breakdown`, arc `aria-hidden` via a shared non-focusable ring face (a `role="meter"` inside a button is presentational). Shipped assertions updated: `TokenStatsBar.test.tsx:203-227`, `SessionHeader.layout-redesign.test.tsx:95-106`, `SessionHeader.mobile-layout-switch.test.tsx:100-111`. Meter semantics on desktop are dropped deliberately (BREAKING, mirrors the shipped mobile button) — trade-off (durable): the value stays in the accessible name and visible text.
- Popover (accessible name `Context usage`): non-modal, `LayerPortal` + `fixed z-popover` (`index.css:34,44`); Escape closes and returns focus to the ring, an outside click closes and leaves focus where the user clicked; usage line (mobile keeps ` · <cost>`), stacked bar, six rows (`≈`, counts), `Details`. No breakdown → `Breakdown appears after the next model request.`, `Details` disabled (single state: attach-time replay vs live `turn_end` cannot reliably tell old bridges from not-yet-measured).
- Desktop `Details` (mock Variant B, accepted 2026-12-08; Variant A modal rejected): closes the popover, opens a non-modal `role="complementary"` drawer (~420 px) labelled `Context breakdown` beside the visible chat; close button; Escape/close returns focus to the ring; no focus trap.
- Drawer focus: opens with focus on its close button; Escape closes it only while focus is inside (non-modal; gap G3). `Show all (N)` only when a table has > 10 rows (G2). Open popover/drawer/sheet re-render live on a newer breakdown (G5).
- Mobile `Details`: closes the popover, opens a full-screen modal sheet with a `Back` button (G4); Back returns focus to the ring button.
- Client state: breakdown cleared on `session_state_reset` (`hooks/useMessageHandler.ts:856`); an open drawer/sheet closes on session switch.
- Tables (drawer + sheet): Tools (name, source stacked under the name, tokens, share), Context files, Skills, System prompt blocks; share-of-section column on all; sorted desc, top 10 + `Show all (N)`; `Overhead` rows on Tools/Context files/Skills; footer `Estimated from the last measured request (HH:MM).`

## Seams under test

- `measureSystemMessage(...)` (pure, `packages/extension/src/context-breakdown/measure.ts`) — L1: blocks/sections partition, items, category ≥ items, chars not bytes, home shortening, bounds/folding.
- `createContextBreakdownHandler({ getAllTools, send, log, homedir })` (bridge) — L1 with fake `context_with_system` / `session_start` / `model_select` / connection events: returns `undefined`, patch-resolved tools, hash gating, cache discard, re-send on connect, once-per-session log, provenance.
- Server `breakdownRelay` + `pi-gateway` frame handling — L1: socket binding, size/shape drop, eviction, attach paths, not in snapshot/event store.
- Client `deriveRows(breakdown, contextUsage)` + `ContextBreakdownPopover` / `ContextBreakdownDrawer` / `ContextRing` — L1 (vitest + RTL); L3 Playwright ring→popover→drawer on the docker harness.
- Bridge forwarder lists (`bridge-handlers/forwarders.ts` enriched/pass-through arrays) — L1: `context_with_system` absent, never an `event_forward`.
- Client per-session breakdown store + `useMessageHandler` `session_state_reset` handling — L1.
- `frameClassOf` in `packages/server/src/pairing/browser-gateway.ts` — L1: `context_breakdown` is `state`, survives back-pressure shedding.
- `pairing/browser-gateway.ts` `replayStoreToSubscribers` — L1 attach path delivering the breakdown.
- `node scripts/theme-token-guard.mjs` — ci/static check: no raw colour literals in the new components.

## Risks / Trade-offs

- **Provider rewrites invisible** (claude-compat etc.): the view shows pi's effective prompt, not the final wire bytes. Accepted (estimate; Non-Goal).
- **Per-request CPU:** one `getCurrentSystemMessage` pass (linear scan of message roles — O(messages) but cheap), one tool-list stringify, one SHA-1 — O(baseline). Budgets: silent (unchanged-baseline) call ≤ 2 ms p95, emitting call incl. fold-to-64 KiB ≤ 10 ms p95 over 200 runs, on a 300 KB baseline with a 2,000-message transcript (task 3.4; gap G6).
  *Measured (task 3.4, `context-breakdown-handler.budget.test.ts`, Apple-silicon dev machine, 3 runs, 300,000-char baseline: 150,000-char prompt over 9 sections + 150 tools × ~1,000 chars, 2,000-message transcript):* silent call p95 0.28–0.34 ms over 1,000 calls (budget ≤ 2 ms); emitting call incl. 300 tools + 300 skills with 200-CJK-char names forcing the 64 KiB fold p95 2.25–2.59 ms over 200 calls (budget ≤ 10 ms).
- **Estimate error:** chars/4 per item can be far from real tokenization for JSON schemas; `≈` everywhere; totals anchored on real usage in the ring.
- **Hidden declarations counted:** in this repo, with the context manager active, `kb_search`, `kb_get`, `kb_neighbors` and `kb_guard_pause` are hidden via `hiddenDeclarations` (`openspec/specs/context-retrieval-tools`) yet still appear in Tools — a known overcount (Non-Goal).
- **Load order:** `context_with_system` handlers after the bridge may still change the transcript; the bridge sees its own position. Accepted.

## Migration Plan

Additive message. Older server ignores the unknown top-level bridge message; older bridge → popover shows "appears after the next model request". Rollback = revert; nothing persisted.

## Open Questions

None. (Details variant decided on the mock: B, right drawer.)
