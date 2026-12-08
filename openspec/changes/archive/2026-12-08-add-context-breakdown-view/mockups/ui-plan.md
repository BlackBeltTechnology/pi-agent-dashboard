# UI plan — add-context-breakdown-view

Surfaces → tokens → states. Every colour by token name (see root `ui-contract.md`, `packages/client/src/index.css`).

## S1. Desktop header ring → breakdown popover

- Entry: `ContextRing` in the `SessionHeader` meta line becomes a `<button>` (accessible name `Context 13% used, 127.0k of 1.0M tokens — show breakdown`); arc SVG `aria-hidden`, single tab stop.
- Popover: `LayerPortal` + `fixed z-popover`, non-modal `role="dialog"`, `aria-modal="false"`, Escape / outside click closes, focus returns to ring. Width ~320 px.
- Content top→bottom:
  1. Usage line (existing format): `13% · 127.0k of 1.0M tokens` + muted `≈ estimate` hint.
  2. Stacked category bar (8 px, `rounded-full`, track `--border-secondary`), one segment per category.
  3. Category rows: swatch · label · count hint · tokens · share. Rows: System prompt, Tools (`45 tools`), Project context (`3 files`), Skills catalogue (`130 skills`), Messages, Free.
  4. `Details` button (secondary) → S2.
- Category colours (swatch + segment; colour never the only cue — every row has text):
  System prompt `--text-secondary` · Tools `--accent-blue-text` · Project context `--accent-green-text` · Skills `--accent-orange-text` · Messages `--accent-purple-text` (verify exists, else nearest accent) · Free = track.

## S2. Details panel (variant decision on the mock)

- ~~Variant A — modal dialog~~ (rejected 2026-12-08).
- **Variant B — right drawer** over the chat pane (non-modal, ~420 px, chat stays visible) — **accepted 2026-12-08**.
- Content: summary bar (as S1.2) + four sections, each a table sorted by tokens desc, top 10 + `Show all (N)`:
  - Tools — name · source (`builtin` / `sdk` / npm package name / `extension`) · tokens · share
  - Context files — path (`~`-shortened by the bridge, middle-truncated, full path tooltip) · tokens · share
  - Skills — name · tokens · share
  - System prompt blocks — prompt section name (`base`, `tools`, `rules`, `docs`, `addendum`, `cwd`, extension sections) · tokens · share (`other` last)
  - `Overhead` row closes Tools, Context files and Skills
- Footer note: `Estimated from the last measured request (12:41).`

## S3. Mobile

- `ContextRingButton` popover: existing usage line + S1.2 bar + S1.3 rows + `Details`.
- Details → full-screen sheet with the S2 sections stacked.

## States

| State | Popover | Drawer / sheet |
|---|---|---|
| Breakdown present | bar + rows | tables |
| No breakdown (not measured yet, or older bridge) | usage line + `Breakdown appears after the next model request.`, `Details` disabled | n/a |
| Usage unknown | ring not rendered (unchanged) | — |
| Over window (>100%) | bar full, Free `0` | — |
