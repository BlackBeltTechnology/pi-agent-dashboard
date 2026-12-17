# Design

## Context

See proposal.md (Why). Current state the approach depends on:

- `useStopOnLeave` (`packages/mockup-loop/site/Site.tsx:94-113`) unloads a pane when it is off screen after any trusted `wheel/touchmove/keydown/pointerdown/hashchange` (or a pane's forwarded `mkInput`), and otherwise calls `el.scrollIntoView({block:"nearest"})`. It comes from archived design B4 (`openspec/changes/archive/2026-12-07-redesign-settings-ux-and-onboarding/design.md:204`), which added the scroll-back because layout shifts were otherwise stopping panes. Used by `PaneFrame` (`Site.tsx:412`) and `Player` (`Site.tsx:139`).
- The pane runtime already has a hold state: `mkHidden` → `gate.setHidden` (`packages/mockup-loop/site/pane-runtime.ts:205-212`, `step-gate.ts:152`). `PaneFrame.onReady` always sends `mkHidden:false` (`Site.tsx:456`). `measureStage` (`pane-runtime.ts:237`) runs after the gate is created (`:211`) but never waits on it, and aborts on a 15 s wall-clock budget (`:22`, `:135`). The pane clock advances in real time and has no pause (`site/clock.ts:20`).
- `ALL`, `CLOSED`, `ERRORS` and the derived problem lists are module constants derived from the `virtual:mock-site/mocks` import (`Site.tsx:12`, `:19-35`). A mock section renders only when `thumbs[m.id]` exists (`Site.tsx:724`). The plugin answers every add/unlink of `mock.tsx` or `decision.json` with `ws.send({type:"full-reload"})` (`packages/mockup-loop/src/mock-site/plugin.mjs:246-264`). Every document imports all open mocks through that module (`plugin.mjs:237-239`).
- `PaneOnly` starts the runtime in a `useEffect(…, [])` with `ready`/`remount` closures over its own state (`Site.tsx:340-361`). Fast Refresh re-runs effects of re-executed components.
- The hash effect depends on `[hash, thumbs]` (`Site.tsx:695-715`). For a page reference it runs `scrollTo(0,0)` on every re-run. For a ring inside an iframe it scrolls the side into view to mount the lazy pane, then `findInFrame` scrolls to the ring (`Site.tsx:557`).
- There is no error boundary (`packages/mockup-loop/site/main.tsx:11`). One render error unmounts the shell: observed blank body, `scrollY` 0.
- Per-pane height: a body `ResizeObserver` plus a 250 ms `setInterval` poll (`Site.tsx:327`). `findInFrame` waits up to `STAGE_WAIT_MS` (20 s) for a measuring pane's stage, then 3 s for the ring. Spotlight: an endless rAF `follow` loop (`site/script.ts:86-90`). Ring line: each ring's observers run `clampRingLine` synchronously, and each run toggles a class on `<html>` (`site/ring-line.ts:26-56,79-90`).
- The boot guard's optimizer recovery reloads with `__mock_retry=1` (`src/mock-site/boot-guard.js:142-147`). Storage access goes through `readStore`/`writeStore`/`isOpaque` (`site/frame-env.ts`) because it throws in opaque frames. The opaque-frame notice lists the features that are off (`Site.tsx:775`), pinned by `tests/e2e/live-preview/mock-site-opaque.spec.ts`. `mock-check` (`src/mock-site/check.mjs`) does not look for render errors.
- `main.tsx` is the entry of both the shell and every `?pane=` document.
- The thumbnail index is cached per page per mock (`Site.tsx` `thumbIndexes`). The main spec requires that thumbnails are known before a mock's first paint (`openspec/specs/mockup-site-player/spec.md` "Play placeholders show the first state at final size"), so the section gate stays.
- Vite 6.4.3 is installed; the peer range is ≥5.4.21 (`packages/mockup-loop/package.json:74`). In other projects the site runs from `node_modules`, where `@vitejs/plugin-react` does not transform files, so there is no React refresh boundary.

## Goals / Non-Goals

**Goals:** each requirement in `specs/` holds in Chromium against a real mock site; fewer long tasks on scroll than the baseline (7 tasks ≥125 ms on load, 144–155 ms tasks while scrolling); no programmatic page scroll except reference navigation and place restore.

**Non-Goals:**
- Throttling a held pane app's own timers and CSS animations (the held-pane cap of 3 bounds this).
- Avoiding the reload Vite forces when it re-bundles dependencies for a newly imported package (place is restored instead).
- Vite's compile-error overlay for transient syntax errors: it keeps scroll and clears on the next good save.

## Decisions

### D1 — Mock list is a hot-accepting store, not module constants (durable)
**Context:** a full reload is the main cause of the jumps, and React refresh boundaries are not guaranteed (node_modules installs).
**Choice:**
- A new `site/mock-store.ts` holds `{mocks, closed, errors, version}`. It calls `import.meta.hot.accept("virtual:mock-site/mocks", m => set(m))` and exposes `useMocks()` via `useSyncExternalStore`. It is the only importer of the virtual module: `Site.tsx`'s value import is removed.
- `Site.tsx` derives `ALL`, the problem lists and `isoPanes` from the snapshot (memoised per version).
- The plugin replaces `ws.send({type:"full-reload"})` with `srv.reloadModule(mod)` for the virtual module (no-op when no page loaded it). Watcher events are coalesced for 300 ms, so a directory move (`unlinkDir` + `add`) is one update. Updates to `mock.tsx` propagate through the virtual module to the store, so `Site.tsx` never re-executes on mock edits.
- App component edits reach a failed boundary by one of two paths: React Refresh where the project's React plugin transforms the file, or, where it does not, propagation up through `mock.tsx` → virtual module → store (version bump).
- On a version change the shell refetches `__mock/decisions` and invalidates the per-page thumbnail *request* cache (`thumbIndexes`). It does not clear the Shell `thumbs` state: the shown mock's old index stays until the refetched one replaces it (one request). A section that has painted once is latched and never re-gated, so it never unmounts on an update. The first-paint gate is unchanged for sections that have not painted yet.
- When the shown mock's id disappears, the page shows the next listed mock but keeps the hash. If the id reappears (a move), the hash selects it again.

**Rejected:**
- Keep full-reload + restore place: still drops running panes and flashes.
- Custom HMR event + "Reload" notice: the spec "Edited and added mocks reach the page" requires ≤ 5 s without manual action.
- Fast Refresh of `Site.tsx`: no boundary under node_modules, and it re-runs effects.

**Fallback:** when Vite cannot apply the update (dependency re-bundle, no accepting importer), it full-reloads, and D4 restores the place. Vite ≥5.4 provides `server.reloadModule`; CI covers only the installed version (risk below).

### D2 — Leave = hold through the existing step gate (durable)
**Context:** the B4 unload exists to save load. A held pane runs no script steps and its clock stands still; memory is bounded by a cap on held panes.
**Choice:**
- `useHoldWhenAway(ref, active, onAway(kind), onBack)` uses an IntersectionObserver (any intersection = visible, `kind: "view"`) plus `visibilitychange` (`kind: "tab"`). No input listeners and no `scrollIntoView`. `mkInput` forwarding stays, but only D5 consumes it.
- `PaneFrame` sends `mkHidden:true/false`. `onReady` sends the *current* visibility instead of a constant `false`.
- The runtime pauses the pane clock (new `pause()/resume()` on `PaneClock`), gates measuring steps on the same hidden state, and holds at the next step boundary. A step already in flight finishes: one step at most.
- `Player` clears and restarts its interval.
- The window-level held registry (`site/held-registry.ts`, pure policy; instance on `window.__mkHeld` so a module re-execution keeps its count) counts only scripted pane documents held with `kind: "view"`, in any state (playing, paused, finished). When a 4th one becomes held, the one held longest unloads and re-arms its Play overlay with the reason line (mock frame 4). Tab-hidden holds, panes in view, and any pane while another pane is fullscreen never count and are never evicted. The steps `Player` has no document and only pauses.
- Each `PaneFrame` keys its started state on a `scriptSig` prop: a stable serialisation of the whole script (every field; functions by source text), computed by pure `site/script-sig.ts`. A hot update that changes it unloads the pane (Play overlay, new step bar).
- While hidden, the measuring run's 15 s budget is paused, so it counts visible time only.
- Leaving the mock still unmounts, through normal React unmount.

**Rejected:**
- Keep unload but drop the scroll-back: still loses progress on a small overscroll.
- Keep playing off screen: CPU, and the state moves on unseen.
- Cap all started panes (it could evict a visible pane).

### D3 — Error boundaries around every independently failing part
- `PartBoundary` (class component, `site/part-boundary.tsx`) wraps each `FrameView`, `LocateView`, `Overview`, each non-isolated pane canvas and each mock section.
- In `PaneOnly` it wraps only the rendered content (the keyed canvas), never `PaneOnly` itself, so the runtime host stays mounted.
- The panel shows mock id, frame/pane ref, message and a Retry button.
- It resets on Retry, or when the store version changes **while it is in error**. Healthy boundaries never reset, so no remount happens on unrelated updates.
- React Refresh retries failed boundaries for component-level edits.
- Errors go to `console.error`, not `__mock/client-error`: that ring drives the site's degraded verdict (`src/mock-site/client-errors.mjs`). The panel carries `data-mk-part-error="<ref>"`; `mock-check` scans every measured document for it and exits non-zero naming the ref and the message, so agents see failing parts.

### D4 — Place restore and default pin (shell only)
- Runs only in the shell document (no `?pane=`), and only through `readStore("session")`/`writeStore("session")`: per tab, so a new tab on the same URL never restores another tab's place. Restore and the default pin are both skipped when `isOpaque()`, and the opaque notice adds "scroll restore after reload" to its list.
- Record: `mk-place = {href, mock, y, at}`, where `href` has `__mock_retry` stripped. Written on `pagehide` and `vite:beforeFullReload`.
- On boot with a record for the same normalised `href` whose `mock` is the shown mock and that is under 10 min old: set `history.scrollRestoration = "manual"`, skip the reference navigation (D5) for this load, wait for the shown section to render (bounded 3 s), `scrollTo(0, y)`, then delete the record. The section wait is bounded to 10 s.
- With no hash, the shown mock is written with `history.replaceState`, and the Shell's `hash` state is set in the same step, so selection follows the pin (no `hashchange` fires).
- Logic: pure `site/place.ts`.

### D5 — Reference navigation is bounded
- The hash effect depends on `[hash]` only.
- Navigation: wait for the mock section to render (MutationObserver on `.mk-main`, 10 s budget), then resolve the deepest target. If it is a ring inside a lazy non-scripted pane, scroll its side into view (which brings the pane near; group 8 adds queue priority), then run `findInFrame` with its existing budgets (stage ≤ 20 s, then 3 s). Scripted panes keep load-on-Play: a reference never starts one. Worst case: 10 s + 23 s.
- The navigation ends when the target is reached, a budget runs out, or the reviewer moves the page: trusted `wheel`, `touchmove`, `keydown`, `pointerdown` on the shell, or a pane's forwarded `mkInput`. The site never scrolls for it afterwards, so late thumbnails or decisions cause no scroll.
- A page reference scrolls to the top only on a real navigation (`hashchange`, or initial load without a place record).

### D6 — Bounded work
- **Idle mount queue** (pure `site/mount-queue.ts`): lazy panes that come `near` enqueue. One mounts per `requestIdleCallback({timeout:300})` slot (`setTimeout(…, 50)` fallback), nearest to the viewport centre first. An explicit Play and a reference-priority pane mount at once.
- **Height:** remove the 250 ms poll. Post from one rAF-debounced trigger fed by:
  - a ResizeObserver (`documentElement`, `body`);
  - a MutationObserver on `body` (`childList`, `subtree`, `characterData`, `attributes`);
  - capture-phase `transitionend`, `animationend` and `load` (images);
  - `document.fonts.ready`;
  - a layout effect after the runtime ready/remount commit.
- **Spotlight:** the follow loop stops after 10 unchanged frames and marks itself `data-mk-follow="off"`; it never runs while the pane is held. It restarts on: step start, resume, target/doc `ResizeObserver`, capture-phase `scroll`, `transitionrun`/`animationstart`, and a `body` MutationObserver (`childList`, `subtree`, `characterData`, `attributes`). Records whose target is the spot element, the cursor or the caption (or inside them) are ignored, so the spotlight's own writes never restart it. The loop also keeps running while `document.getAnimations()` reports a running animation (Web Animations API moves leave no mutation). It positions by `transform: translate()`; width/height are written only when they change.
- **Ring line:** a per-document scheduler. Observers only mark rings dirty; one microtask flush per observer delivery toggles `MEASURING` once, reads all dirty rings, then writes all insets. Microtask (not rAF) keeps the write in the same frame, so lines never trail their part.

### D7 — Runtime once per document, host by reference
`startPane` runs once per document, guarded by `window.__mkRuntime`, which holds the runtime state. The runtime calls `ready`/`remount` through `window.__mkPaneHost`, which every `PaneOnly` render updates. A remounted `PaneOnly` (Fast Refresh with a changed hook signature) initialises `ready` from `__mkRuntime.ready` and receives remounts.

## Risks / Trade-offs

- [`reloadModule` on a virtual module differs across Vite majors in the peer range] → the plugin test loads an accepting importer and asserts an `update` (not `full-reload`) on the installed Vite; the D4 restore covers any fallback.
- [Held panes keep their app's own timers/animations] → at most 3 held panes; held panes run no script step and their clock stands still.
- [A decided mock's module stays in an open page's module cache] → spec wording "when it loads" plus "stops rendering"; fresh documents never import it.
- [Removing `mkInput` and the scroll-back reverses archived design B4] → the spec delta renames the requirement; the B4 rationale (a layout shift stops panes) no longer applies because a shift now only holds.
- [The rAF-debounced height MutationObserver fires often in animated panes] → it only schedules one read per frame, cheaper than the forced 4 Hz layout it replaces.
- [A deleted `mock.tsx` races Vite's own unlink handling against the coalesced `reloadModule`] → the virtual module's `load` re-runs discovery, so any re-import sees the current set; the "Shown mock removed" browser test covers the delete path.
- [Briefly stale thumbnail after a mock edit (until the refetch, one request)] → accepted; the alternative (clearing state) unmounts the section.
- [Render errors caught by a boundary no longer reach `serve_mock_site{status}`] → `mock-check` fails on them (D3).
- [Vite 5.4 / 7.x `reloadModule` behaviour unverified offline] → CI covers the installed 6.4.3; the full-reload fallback plus D4 keeps older/newer Vite usable.

## Migration Plan

No data migration. Rollback = revert the change. Tests asserting the old contract are rewritten in the owning groups: `src/__tests__/mock-site-load-budget.test.ts` E2, `src/__tests__/mock-site-load-budget-browser.test.ts` F2/F3/F6, `tests/e2e/mock-site/mock-player.spec.ts` F8–F12 (run with `npm run test:e2e:mock-site`), and the opaque notice wording in `tests/e2e/live-preview/mock-site-opaque.spec.ts`.

## Seams under test

- Real mock site in Chromium (`startMockSite` + `makeServableFixture`, as in `src/__tests__/mock-site-load-budget-browser.test.ts`): catches hold/resume, no scroll-back, boundaries, in-place updates, place restore, reference navigation, single runtime. Misses paint cost.
- Plugin with a real Vite dev server (`src/__tests__/mock-site-load-budget.test.ts`, extended to load `site/mock-store.ts` as the accepting importer and to spy on the payloads sent through `server.ws` / `server.environments.client.hot`): catches `reloadModule` → `update` per file event. Misses client application of the update.
- `site/held-registry.ts` (new; pure eviction policy), `site/mount-queue.ts` (new; ordering and one-per-slot with an injected scheduler), `site/place.ts` (new; record normalisation, expiry, pin decision): catch policy edge cases. They miss DOM wiring.
- `site/clock.ts` `createClock` (existing seam, new `pause/resume`): catches frozen pane time; misses the wiring to hold.
- `site/script-sig.ts` `scriptSig(script)` (new; pure, so signature equality is testable without a browser): catches caption-preserving script edits; misses the unload wiring.
- `mock-check` via `headlessMain(["check", id])` (`src/mock-site/headless.mjs`, existing): catches failing parts reported to agents; misses in-page rendering.
- Playwright `tests/e2e/mock-site/mock-player.spec.ts` (existing L3): the player contract against the docker harness.
