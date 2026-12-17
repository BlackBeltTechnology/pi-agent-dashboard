# Test Plan — move-canvas-server-chip-to-dock-lane

Stage: design   Generated: 2026-12-17

No clarifications: every Triple fills from the specs (5 000–60 000 ms, 30 s, 10 min, 64-char keys, 80/120/24-char caps, 44 px, 375 px, 375×320, 3 000 ms probe timeout).

Level note: L1 is vitest. Component render tests in this repo are `*.test.tsx` next to the `*.test.ts` glob in the pipeline config (precedent: `packages/client/src/components/chat/__tests__/ComposerDock.collapse.test.tsx`).

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | composer-dock › Lanes render only with content, in a fixed order | EP | L1 | automated | lanes processes, changes, openspec, preview, queue, btw, context given in reverse | `orderLanes` | keys in order processes, changes, openspec, preview, queue, btw, context |
| E2 | surfacing › clamped time limit | BVA | L1 | automated | `ttlMs` 1 000 / 4 999 / 5 000 / 60 000 / 60 001 / absent | store accepts the surface | effective TTL 5 000 / 5 000 / 5 000 / 60 000 / 60 000 / none |
| E3 | surfacing › Plugins surface rows (key) | BVA | L1 | automated | keys of 1, 64 and 65 chars, `""`, `a/b` | plugin request | 1 and 64 accepted; 65, `""`, `a/b` refused with a no-op end, nothing stored |
| E4 | surfacing › Plugins surface rows (text caps) | BVA | L1 | automated | title 80/81, detail 120/121, action label 24/25 chars | row renders | 80/120/24 shown whole; 81/121/25 cut to the cap with `…` |
| E5 | surfacing › stack by arrival and reveal inline | EP | L1 | automated | 1, 2, 3 active surfaces from different sources, collapsed dock | render; activate "+1 more"; expand then collapse | 1→1 row; 2→2 rows; 3→2 rows newest first + "+1 more"; after activate→3 rows, dock collapsed; after expand/collapse→2 rows + "+1 more" |
| E6 | surfacing › keys scoped by source | decision-table | L1 | automated | host `preview:4620` active | plugin requests `preview:4620`, user closes plugin row | host row unchanged and rendered; host declaration not settled |
| E7 | surfacing › rate limit | BVA | L1 | automated | plugin P accepted new key at t=0 for session A | new key at t=29 999 ms; t=30 000 ms; same key at t=5 000 ms; refused request at t=20 000 then new key at t=30 000 | 29 999 refused; 30 000 accepted; same-key update accepted with new title; refusal does not move the window |
| E8 | surfacing › plugin close mutes | BVA | L1 | automated | user closes P's row at t=0; `onDismiss` spy | P requests at t=9:59.999 and t=10:00.000; Q requests at t=1 s | 9:59.999 refused; 10:00.000 accepted; Q accepted; `onDismiss` called exactly once |
| E9 | surfacing › render gating | decision-table | L1 | automated | `live` × collapsed × peeked × bar shown × chat pane visible (32 combinations) | render with one active surface | the row renders only for live=1, collapsed=1, peeked=0, bar=1, visible=1 |
| E10 | composer-dock › Preview declaration settles once | state-transition | L1 | automated | declaration `d1` on port 4620 | close; bridge re-announce `port:4620`; new `canvas()` `d2`; open `d2` then reselect; 21 declarations | no surface after close or re-announce of the same declaration; `d2` surfaces; no surface after open+reselect; the 21st evicts the oldest settled id only |
| E11 | composer-dock › summary bar pin, order, separator | EP | L1 | automated | collapsed dock with (a) all lanes, (b) Preview only | render bar | (a) Preview segment is the last child, outside the truncating span, accessible name in shown order; (b) text `1 preview server`, no `·` |
| E12 | composer-dock › Dock renders when it has content | EP | L1 | automated | session with no content; session with only a declared server | render `ComposerDockHost` | no dock; dock with a Preview lane |
| E13 | surfacing › auto-hide setting off | decision-table | L1 | automated | `dockSurfaceAutoHide=false`, surface `ttlMs=5 000` | 60 s of visible time | row still rendered, no remaining-time text |
| E14 | surfacing › known sessions and sweep | EP | L1 | automated | known ids {A}; stored records for A and Z | request for unknown `Z`; store load | request refused; record for Z removed, A kept |
| E15 | surfacing › Auto-hide surfaced rows setting | EP | L1 | automated | each of the 3 display-pref presets; old prefs file without the field | resolve prefs; server backfill/merge | `dockSurfaceAutoHide === true` everywhere; old file backfilled to `true`; user `false` survives merge |
| E16 | surfacing › fit the pane (row budget) | EP | L1 | automated | row table entries `composer-dock:collapsed`, `composer-dock:collapsed-yolo` | read bound | bound equals bar (+YOLO) as before; surfaced rows not part of the bound |
| E17 | plugin-host-api › Dock surface support / Public surface v1 members | EP | L1 | automated | `public.ts` with `useDockSurface` | host-api surface gate | snapshot lists `useDockSurface` and its input type (with `onDismiss`); version one minor above the previous |
| E18 | docs (end-user-documentation registry) | EP | L1 | automated | new `chat/session-context` registry entry with `specs: ["composer-dock"]` | `docs-registry.test.ts` | passes; every listed spec has a dir under `openspec/specs/` |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | surfacing › Surface arriving during a peek waits | state-transition | L1 | automated | collapsed dock, peek open | surface becomes active; peek ends | no row while peeked; exactly one row after the peek ends |
| F2 | composer-dock › peek arm condition | state-transition | L1 | automated | collapsed dock with one surfaced row, fine hover | pointer rests 300 ms on the bar below the speed cutoff; then click | no peek overlay; click sets `aria-expanded="true"` |
| F3 | surfacing › announce once per surface | state-transition | L1 | automated | surface "Subagent review finished" rendered once | expand then collapse; same-key replacement, same title | live region text set once in total |
| F4 | surfacing › never take focus | invariant | L1 | automated | focus in the composer editor | a surface becomes active and renders | `document.activeElement` is still the editor |
| F5 | surfacing › Escape closes | state-transition | L1 | automated | focus on a surfaced row's action | press Escape | row gone; focus on the summary bar |
| F6 | surfacing › Row body does not expand | invariant | L1 | automated | collapsed dock, one row | click the title text | dock stays collapsed, row still rendered |
| F7 | surfacing › Hover pauses the time limit | state-transition | L1 | automated | row with 3 s remaining (fake timers) | pointerenter, advance 10 s; pointerleave, advance 3 s | still shows `3s` after 10 s; gone after leave + 3 s |
| F8 | surfacing › Hidden chat pane pauses the time limit | state-transition | L1 | automated | row with 10 s remaining | chat pane hidden (full editor) 30 s, then visible | row renders again with `10s` |
| F9 | surfacing › row in flow, no overlap | invariant (geometry) | L3 | automated | docker harness session, collapsed dock, chat pinned to bottom, declared server | Preview surface renders | row box inside the dock border; no intersection with the last transcript row or the chat scrollbar; header/toolbar boxes unchanged |
| F10 | surfacing › Scrolled-up transcript keeps its position | invariant | L3 | automated | transcript scrolled up 400 px | row appears, then is closed | `scrollTop` unchanged both times |
| F11 | composer-dock › Preview segment stays visible on a phone | invariant (geometry) | L3 | automated | 375 px viewport, collapsed dock with all lane summaries + server | layout settles | Preview segment box fully inside the bar; an earlier segment ends with an ellipsis; bar height 44 px |
| F12 | surfacing › Phone targets | BVA | L3 | automated | 375 px, one surfaced row + "+1 more" | measure | Open, close and "+1 more" each ≥ 44×44 CSS px and fully visible |
| F13 | surfacing › Short pane keeps the composer visible | invariant (geometry) | L3 | automated | 375×320 viewport, 3 surfaces, "+2 more" activated | layout settles | composer card box inside the chat pane; bar fully visible; rows container scrollable |
| F14 | surfacing › Surface on another session stays hidden | state-transition | L1 | automated | surface for A, B bound | bind B; bind A | no row in B; row in A |
| F15 | composer-dock › declared on an unbound session | state-transition | L1 | automated | B bound; A declares `d1` | bind A (collapsed) | A shows a surfaced Preview row |
| F16 | composer-dock › frozen dock | EP | L1 | automated | `live=false` dock, declared server, active surface | render | no Preview lane, no surfaced row |
| F17 | composer-dock › Compact mode opens through the sheet | state-transition | L1 | automated | 480 px column, collapsed, server, no surface | click bar; click Preview chip; click Open | sheet shows title, address, Open; `openServer(4620, path)` called once |
| F18 | surfacing › row looks part of the dock | visual/subjective | — | manual-only | surfaced row in base dark, base light, one non-base palette | a human compares it with the mock `#/9` | [judgment: row reads as part of the dock surface, no seam artifacts — no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | composer-dock › Failed probe keeps the surfaced row | fault-injection (abort) | L1 | automated | `openServer` reports `not-running` | activate Open on the surfaced row | row stays with "Server not running"; no preview opened; declaration not settled |
| X2 | composer-dock › Preview lane (timeout) | fault-injection (delay) | L1 | automated | `openServer` reports `not-responding` (> 3 000 ms) | activate Open | row shows "Server not responding"; Open re-enabled |
| X3 | composer-dock › Open probes only on activation | fault-injection (spy) | L3 | automated | route intercept on `127.0.0.1:4620` | declare server; lane + surface render for 5 s; then click Open | 0 requests before the click; exactly 1 probe after |
| X4 | surfacing › Plugin text is not markup | fault-injection (malicious input) | L1 | automated | title `<img src=x onerror=alert(1)>` | row renders | text shown literally; no `img` element in the row |
| X5 | surfacing › invalid icon | fault-injection (malformed input) | L1 | automated | `icon` = `"javascript:alert(1)"` and a 10 000-char string | row renders | generic icon `d` used; no plugin string in the DOM |
| X6 | surfacing › throwing action | fault-injection (abort) | L1 | automated | `onActivate` throws | click the action | row stays; dock still renders; `console.warn` names the plugin |
| X7 | surfacing › throwing onDismiss | fault-injection (abort) | L1 | automated | `onDismiss` throws | user closes the plugin row | row gone; plugin muted; dock still renders |
| X8 | surfacing › storage failure | fault-injection (abort) | L1 | automated | `localStorage.getItem`/`setItem` throw `SecurityError` | request, close, reload the store | no throw; rows render; the close is held in memory for the page |
| X9 | plugin-host-api › No host surfacing is a no-op | fault-injection (missing dependency) | L1 | automated | `useDockSurface()` without `requestSurface`, and without a current plugin id | request + call end | nothing renders, nothing throws, end is a no-op |
| X10 | plugin-host-api › Old host refuses a plugin that needs surfacing | EP | L1 | automated | host at previous minor, plugin `hostApi` caret at the new minor | discovery | `compatible:false`, reason `host-api` |
| X11 | auto-canvas › Declared server never enters the tray | EP | L1 | automated | canvas state with a server chip, no mobile target | render `CanvasDriver` | no `canvas-chip-tray` element in the anchor or the fallback; `setActiveCanvasPort` called with 4620 |
| X12 | auto-canvas / composer-dock › server chip location | state-transition | L3 | automated | docker harness; agent `canvas({target:{kind:"server",port}})` and a loopback `url` declare with path `/app` | declare | Preview lane shows the title and `127.0.0.1:<port>` (`/app` for the URL); no `canvas-server-chip` element |
| X13 | composer-dock › Server chip without a live dock | state-transition | L3 | automated | declared server | switch the editor to full width; back to split | no server affordance anywhere in full mode; Preview lane back in split mode |
| X14 | auto-canvas › Mobile tap-to-open chip floats too | EP | L1 | automated | mobile tier, pending URL target, no server | render `CanvasDriver` | tap-to-open chip in the slot, left-aligned to the slot edge |

---

## Coverage summary

- Requirements covered: 24/24 (composer-dock-surfacing 8, composer-dock 7, auto-canvas 2 kept + 1 removed migration, plugin-host-api 2, tray scenarios via X11/X14/F9–F13)
- Scenarios by class: edge 18 · perf 0 (no performance requirement) · frontend 18 · error 14
- Scenarios by level: L1 41 · L2 0 · L3 8 · — 1
- Scenarios by disposition: automated 49 · manual-only 1

## New infra needed

- none (L3 uses the existing docker harness; a new spec file `tests/e2e/composer-dock-surfacing.spec.ts`).
