# Proposal

## Why

The live mock site is flaky in daily review. Playing panes stop unexpectedly, the page jumps (often to the top), and scrolling past newly mounting panes janks. With many agent sessions editing client code and mocks at the same time, every edit or new mock reaches the open tab as a reload, a hot update, or a render error. The site has no defence against any of these. Observed on :5299: one render error unmounted the whole shell (blank page, scroll 0); a non-input scroll was snapped back within ~20 ms; 7 long tasks (125–226 ms) on load and 144–155 ms tasks while scrolling.

## What Changes

- **A failing mock part never blanks the page.** An error boundary per pane and per frame (plus a per-mock-section fallback) shows the error in place, with the mock id, frame and message, and a Retry control. The rest of the page and its scroll position stay. A hot update retries automatically.
- **Leaving a pane holds it in place (BREAKING for the player contract).** A playing scripted pane or steps player that goes off screen, or a hidden tab, is *held*: same document, same step, no CPU. It resumes when visible again. Pane time stands still while held. Reviewer input no longer matters, and the shell never scrolls the page to chase a pane (removes the archived B4 scroll-back). At most 3 panes held out of view stay loaded per page; when another becomes held, the one held longest unloads and re-arms its Play overlay with a one-line reason. Panes in view and tab-hidden holds never count. A hot update that changes a started pane's script unloads it. Opening another mock still unloads.
- **Mock-set changes update open tabs in place.** Adding or removing a `mock.tsx`, or a `decision.json` change, hot-updates the mock list (new mocks appear, decided mocks turn into their closed entry) instead of a full reload. Running panes keep playing. The exception is a dependency re-bundle for a newly imported package: Vite forces a reload there, and the place is restored.
- **A reload keeps the reviewer's place.** When a full reload still happens (Vite fallback, optimizer recovery, a manual reload), the selected mock and scroll position are restored. The default mock is pinned in the URL hash, so a new mock never switches the view.
- **Reference navigation is bounded.** The site scrolls for a reference only while navigating to it (including mounting a lazy pane first). It stops when the target is reached, when the reviewer scrolls, or when the target cannot be found within the lookup budgets. It never scrolls again when late data such as the thumbnail index arrives, and a reference never starts a scripted pane.
- **Pane runtime starts once per document**, also across hot updates. A mock edit never starts a second script runner inside a playing pane.
- **Bounded pane work (performance):**
  - The spotlight follows its target only while the target moves (no endless per-frame loop) and moves by `transform`.
  - Ring-line clamps are coalesced into one batched read/write per animation frame per document.
  - The 250 ms per-pane height poll is removed.
  - Lazy pane documents mount one per idle slot, nearest first (a reference target first).
- Mockup: openspec/changes/fix-mock-site-stability/mockups/2026-12-17-mock-site-stability (in this change). Covers the in-place error panel (frame and pane), its fixed-by-next-save state, and the evicted held pane's Play overlay with its reason line.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `mockup-site-player`: "Leaving a pane stops it at once" becomes "Leaving a pane holds it in place" (hold/resume with pane time standing still, no input tracking, no scroll-back, at most 3 held panes).
- `mockup-live-component-site`:
  - "Animated frame steps": leaving holds instead of stopping.
  - "Reference links and deep-link navigation": bounded navigation scroll.
  - "Mock directory layout and discovery": add/remove updates in place.
  - "Page-level accept and reject": decision changes reach open tabs without a page reload.
  - New: failing parts are contained, a reload keeps the reviewer's place, pane work is bounded, the runtime starts once per document.
- `mockup-site-load-budget`: "Only open mocks are imported" and "Archived mocks are never watched" update open tabs in place instead of reloading them.
- `mockup-site-scripted-interaction`: "Deterministic time and play-once runs": pane time stands still while a pane is held.

## Impact

- Code:
  - `packages/mockup-loop/site/Site.tsx`: error boundaries, hold-on-leave hook, held-pane cap, hash/restore effect, idle mount queue, section render timeout, runtime-once guard.
  - `packages/mockup-loop/site/pane-runtime.ts`, `clock.ts`: hold through the existing step gate `mkHidden`, clock pause, gated measuring.
  - `packages/mockup-loop/site/script.ts`: spotlight follow.
  - `packages/mockup-loop/site/ring-line.ts`: batched clamp scheduler.
  - `packages/mockup-loop/site/site.css`: spot transform.
  - `packages/mockup-loop/src/mock-site/plugin.mjs`: `server.reloadModule` of `virtual:mock-site/mocks` (watcher events coalesced 300 ms) instead of `ws.send({type:"full-reload"})`.
  - `packages/mockup-loop/src/mock-site/check.mjs`: fails on any in-place error panel.
  - Opaque-frame notice wording (adds scroll restore).
  - `packages/mockup-loop/site/AGENTS.md`, `packages/mockup-loop/src/mock-site/AGENTS.md` rows.
- Tests: `packages/mockup-loop/site/__tests__/*`, `packages/mockup-loop/src/__tests__/*` (plugin watcher, load-budget browser F2/F3/F6), `tests/e2e/mock-site/mock-player.spec.ts` (F8–F12 rewritten), `tests/e2e/live-preview/mock-site-opaque.spec.ts` (notice wording).
- No new dependency, endpoint or server route. Boundary errors are not reported to `__mock/client-error` (that ring drives the degraded verdict).
- Docs: none - review tooling internals; the documented `/mockup-loop` entry (`tools/bundled-tools.mdx`) is unchanged. Developer architecture notes for the two durable decisions go to `docs/` via DocScribe (task 12.1); these are not end-user docs.

## Non-goals

- No visual redesign of the mock site shell.
- No change to thumbnail generation or the first-paint thumbnail gate, `mock-check` load budgets, the step bar or fullscreen. (After an in-place update the shown mock's cached thumbnail index is refetched, see design D1.)
- Avoiding the reload Vite forces on a dependency re-bundle (out of our control; place is restored).
- Vite's compile-error overlay for transient syntax errors (it keeps scroll and clears on the next good save).
- `.mk-hit` box-shadow flash and the ring tip's capture-phase scroll listener stay as they are (one-shot / only while a tip is open).

## Discipline Skills

- `performance-optimization`: long tasks and per-frame work; measure before and after with the same recorder.
- `systematic-debugging`: the shell-blanking render error and the double runtime under hot update.
- `doubt-driven-review`: replacing full-reload with `server.reloadModule`, and the BREAKING player contract change.
