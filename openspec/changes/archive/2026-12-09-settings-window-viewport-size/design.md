# Design

## Context

See proposal.md — Why. Today the `window` frame is one class string on the shared `Dialog` panel:
`panelSizeClassName={frame === "window" ? "max-w-[1040px] h-[88vh] max-h-[760px]" : undefined}`
(`packages/client/src/components/overlay/RouteBackedOverlay.tsx:134`). The panel is `relative w-full mx-4 …`
inside a `fixed inset-0 flex` container (`packages/client-utils/src/Dialog.tsx:118`, `:132`), so the used width is
`min(viewport − 32 px, max-w)`. The page column is `w-full max-w-[760px] px-8 …`
(`packages/client/src/components/settings/SettingsPanel.tsx:216`), shared by desktop and phone. Settings is the only
caller of `frame="window"` (`packages/client/src/App.tsx:3730`). The desktop window applies from 768 px wide
(`packages/client-utils/src/useMobile.tsx:15`).

## Decisions

- Window size = `max-w-[min(1360px,max(85vw,1040px))] h-[88vh] max-h-[900px]` in the same `panelSizeClassName`; no new prop, no Dialog change. `w-full mx-4` keeps the 16 px side gaps, so below 1072 px the window is `viewport − 32` exactly as today. Same comma form as shipped arbitrary values (`MentionPicker.tsx:62`).
- 1040 px floor (decided in review): `85vw` alone shrinks the window on 1072–1223 px viewports (below 1072 px `viewport − 32` binds either way); the floor makes the new size ≥ today's at every width. Height needs no floor: `min(88vh, 900)` ≥ `min(88vh, 760)` everywhere.
- Page column `max-w-[760px]` → `max-w-[880px]` in `SettingsPanel.tsx` (880 px is the column the approved Settings mocks already use). A phone screen is narrower than 880 px, so the shared class leaves the phone's rendered layout unchanged.
- Viewport-relative over fixed: chosen by the user over a fixed 1200 × 840 option (mock 2026-12-09).

## Risks / Trade-offs

- [A page laid out for 760 px looks sparse or stretched at 880 px] → frame 4 of the mock walks all 21 rail pages at the new size and checks fit; the new e2e spec checks every rail page fits at three viewports.
- [Popovers bounded by the settings pane change position] → the pane is never smaller than today (floor); `PopoverBoundaryProvider` is unchanged.

## Seams under test

- `RouteBackedOverlay` with `frame="window"` (unit, existing `packages/client/src/components/overlay/__tests__/RouteBackedOverlay.test.tsx`) — catches the window size classes and the visible underlay; misses real layout.
- Settings overlay in a real browser at set viewport sizes (Playwright e2e, **new** `tests/e2e/settings-window-size.spec.ts`; reason: no existing e2e spec measures the Settings window width, the column or sideways overflow — `tests/e2e/overlay-layout.spec.ts` measures vertical clipping only) — catches actual window px size, the 880 px column and sideways overflow on every rail page; misses visual judgement.
