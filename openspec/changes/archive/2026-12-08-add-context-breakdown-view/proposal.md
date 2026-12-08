## Why

The session header ring says *how full* the context window is (`13% · 127.0k of 1.0M tokens`) but never *what* fills it. Claude Code answers that with `/context` (system prompt, system tools, MCP tools, custom agents, memory files, skills, messages, autocompact buffer); the pi dashboard has no equivalent, so a user cannot tell whether 40k tokens of baseline come from tool schemas, a 14 KB `AGENTS.md`, or 130 skill descriptions — and so cannot trim it.

`packages/context-budget` measures a provider payload the same way, but only as a headless CLI run against one request. Nothing carries a live breakdown to the dashboard, and the bridge deliberately forwards no prompt or payload content.

## What Changes

- **Bridge capture.** The bridge observes pi's provider-neutral `context_with_system` hook (observe only, returns `undefined`), reads the effective prompt with pi-ai `getCurrentSystemMessage` / `getCurrentTools` (mid-conversation prompt and tool patches included), and emits a compact numbers-only `context_breakdown` message: categories, per-tool (with `builtin`/`sdk`/`extension` kind and npm package), per-context-file (`AGENTS.md` paths, home as `~`), per-skill, and per-prompt-section sizes. It emits only when the baseline hash (prompt + tools) changes, after session start or model switch, and re-sends its cached breakdown on every (re)connect. Raw prompt text never leaves the pi process.
- **Measurement helper** in `packages/extension/src/context-breakdown/` (pure). `packages/context-budget` is not changed and not depended on.
- **Token estimate.** Sizes travel as characters; the client shows `≈ceil(chars / 4)` — the estimator pi's own compaction uses. `Messages` = live context tokens − baseline, so it follows the ring without new emissions.
- **Server** binds each frame to the sending socket's session, validates shape and size (≤ 64 KiB UTF-8), keeps the latest breakdown per session in a side map (not on the session record, not in snapshots, not in the event store), evicts it with the session, and sends it on every browser attach path.
- **Client — compact view.** The header context ring (desktop and mobile) opens a popover with a stacked category bar and rows: System prompt, Tools, Project context (AGENTS.md), Skills catalogue, Messages, Free — tokens, share, counts.
- **Client — full view.** `Details` opens a non-modal right drawer on desktop (chat stays visible) or a full-screen sheet on mobile, with per-item tables (tools, context files, skills, prompt sections), share-of-section, `Overhead` rows, top 10 + `Show all`.
- **BREAKING (header):** the desktop `ContextRing` changes from a passive `role="meter"` to a button that owns a popover; the arc becomes `aria-hidden` (a meter inside a button is not exposed) and the percentage moves into the button's accessible name.
- **Out of scope:** showing the *text* of an item (the AGENTS.md body, a tool schema) — owned by `add-prompt-snapshot-audit-trail`; no link between the two is promised here. Provider-level payload rewrites (e.g. `claude-compat`) are not reflected.
- Mockup: `mockups/2026-12-08-context-breakdown` (in this change) — accepted; details panel = Variant B right drawer.

## Capabilities

### New Capabilities

- `context-breakdown-capture`: bridge-side measurement — `context_with_system` hook, effective prompt/tool derivation, categories and items, character sizes, emission and cache lifecycle, wire shape and bounds, provenance and path privacy, failure behaviour; server-side binding, validation, latest-per-session retention and delivery.
- `context-breakdown-view`: client presentation — popover category view, details panel with per-item tables, estimate labelling, empty/unavailable states, accessibility.

### Modified Capabilities

- `session-header`: the desktop context ring becomes an interactive button that opens the breakdown popover; the mobile ring popover gains the category breakdown below its existing usage line.

## Impact

- `packages/extension/src/bridge-handlers/context-breakdown.ts` (new), `packages/extension/src/context-breakdown/measure.ts` (new); connection-open hook in `bridge.ts` for re-send.
- `packages/shared/src/` — `ContextBreakdownMessage` protocol type.
- `packages/server/src/` — `pi-gateway.ts` frame binding/validation, `breakdownRelay` side map, eviction in `event-wiring.ts`, attach replay in `browser-handlers/subscription-handler.ts` and `browser-gateway.ts`.
- `packages/client/src/components/session/ContextRing.tsx`, `SessionHeader.tsx`, new popover / drawer / sheet components, i18n strings; updated shipped tests asserting the meter role and the mobile popover text.
- Per-request cost in the pi process: one transcript system-message replay, one tool-list stringify, one SHA-1 — independent of chat length. Emission is rare.
- Compatibility: older bridges never send `context_breakdown` → popover shows "appears after the next model request". Older servers ignore the message. Rollback: revert; nothing persisted.

## Discipline Skills

- `performance-optimization` — the hook runs before every LLM call in the pi process; its cost must be bounded and measured.
- `security-hardening` — the transcript contains user content; the emitted message must carry only names, paths and numbers; the server treats bridge frames as untrusted (session binding, size/shape validation).
- `doubt-driven-review` — protocol message shape and the ring's role change are public contracts.
