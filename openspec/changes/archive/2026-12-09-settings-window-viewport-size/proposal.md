# Proposal

## Why

The Settings window shipped in `settings-plugin-page-placement-seam` has a fixed cap of 1040 × 760 px. It fills a fair share of a 1440 × 900 screen (72% × 84%), but on a 1920 × 1080 screen it takes 54% × 70%, and on 2560 × 1440 only 41% × 53%, so it reads as a small popup on common desktop displays. The user asked for it to be a little bigger and chose a size that follows the viewport (mock approved 2026-12-09).

## What Changes

- On desktop the Settings window is sized from the viewport and never smaller than today: width `min(1360px, max(85vw, 1040px))` (still within the viewport's 16 px side gaps), height `min(88vh, 900px)`, instead of at most 1040 × 760 px. It stays centred over the dimmed, visible dashboard, with "Esc to close" and the bottom fades unchanged.
  - 1024 × 768 → 992 × 676 (as today); 1440 × 900 → 1224 × 792; 1920 × 1080 → 1360 × 900; 2560 × 1440 → 1360 × 900 (cap).
  - The 1040 px floor was chosen in review (best practice: a resize never shrinks a surface); a plain `85vw` would have made the window smaller than today on 1072–1223 px wide viewports (e.g. 1100 px: 935 instead of 1040).
- The Settings page column widens from 760 px to 880 px so the larger window is used by the page, not left empty on the right. The column class is shared with phone Settings; a phone screen is narrower than 880 px, so its rendered layout is unchanged.
- Every built-in Settings page (all 21 rail entries) still fits the window: nothing extends past its right edge and no page scrolls sideways.
- Phone Settings is unchanged (it is not a window).
- Mockup: mockups/2026-12-09-settings-window-bigger (in this change). Accepted 2026-12-09. Real `SettingsPanel` over the real dashboard at 1440, 1920 and 2560 px; frame 4 is a script that opens every rail page on both sides and checks it fits.

## Non-goals

- No change to the rail, the Save bar or any page content; the only layout change is the shared page column width (760 → 880 px).
- No fixed-size alternative (1200 × 840 was offered and not chosen).
- No change to other overlays that use `RouteBackedOverlay` with the default `full` frame.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-panel`: "Settings opens as a window over the dimmed dashboard" changes the window size from a fixed 1040 × 760 cap to `min(1360px, max(85vw, 1040px))` × `min(88vh, 900px)`; "Every Settings page fits the window" is checked at the new size and states the 880 px page column.

## Impact

- `packages/client/src/components/overlay/RouteBackedOverlay.tsx` — `frame="window"` panel size class and its JSDoc ("≤ 1040 × 760").
- `packages/client/src/components/overlay/AGENTS.md` — `RouteBackedOverlay.tsx` row states the old size.
- `packages/client/src/components/settings/SettingsPanel.tsx` — page column `max-w-[760px]` → `max-w-[880px]`.
- `packages/client/src/components/overlay/__tests__/RouteBackedOverlay.test.tsx` — WF1 asserts the old caps; updated.
- `tests/e2e/` — new Settings window-size spec (window px size at four viewports, 880 px column, every rail page fits); no existing e2e spec measures this.
- `packages/docs-site/frames/` — end-user docs frames of Settings were captured at 1040 × 760 (`frames/manifest.json` crop rects); recapture the Settings frames after the change.
- Client only: no server, protocol, plugin API or config change.

## Discipline Skills

None apply: a client-only sizing change with no auth, untrusted input, endpoint, latency budget or irreversible step.
