# Proposal

## Why

The end-user guide at `pi-dashboard.dev/docs/` (`packages/docs-site`, shipped by `add-end-user-docs`) has three gaps:

- **Hard to find.** The landing page (`site/index.html`) does not link to it.
- **Incomplete.** It covers 33 main features across 8 categories. `docs/user-features.md` now lists about 200 user-facing capabilities in 18 sections, after an audit of 1,398 archived proposals.
- **Can't show how.** Its screenshots are PNGs, so they show where a control is but not how a task is done.

The parts needed for animated walkthroughs already exist:

- A registry whose capture targets carry an interaction `Step` list.
- A capture step that boots and seeds a dedicated docker sample dashboard, which includes a faux LLM provider.
- A Playwright driver with a fixed clock.
- A docs CSP that allows `'self'` scripts and frames.
- LFS-backed capture storage with a deploy-time integrity check.

## What Changes

- **Docs link on the main page.** `site/index.html` gets a "Docs" icon link to `/docs/` among the header actions that stay visible at every width; its text label sheds on narrow screens, and the theme toggle never shrinks. `site/` stays framework-free and dependency-free.
- **Full inventory in the registry.** `packages/docs-site/src/docs-registry.ts` grows to cover every user-facing screen and function. Two sources feed it:
  - `docs/user-features.md`;
  - a harvest of user-facing routes, dialogs, settings sections, plugin pages and slash commands from source.
- **Inventory check.** A check reports any user-facing screen in source, and any `docs/user-features.md` bullet, that no registry entry covers or excludes with a reason.
- **Recorded frames replace all PNGs.**
  - **Recording.** Capture records every registry target as standalone, script-free HTML frames in dark and light from the same application state. Typed input, checked state and canvases are preserved. Active content is stripped and harness values are scrubbed.
  - **Storage.** Frames are stored in Git LFS, as the PNGs are today, and checked for size, integrity and leaked values.
  - **Display.** Pages embed frames as inert, script-less iframes, scaled to fit the docs column without reflowing.
  - **Removal.** All PNG screenshots and the PNG machinery (`ThemedShot`, `check-shots`) are removed in this change.
- **Animated walks.**
  - **Declaring a walk.** A registry entry may declare a walk: captioned steps, each with a target and the interactions that perform it, plus an optional outcome caption.
  - **Recording a walk.** Capture resets the seeded harness before each walk. At each step it records the state before acting, then one outcome frame at the end.
  - **Player.** A small player script served from the docs origin animates the frames: the pointer moves to the target, a numbered caption appears, and a ring marks the target. Controls: Pause, step back/forward, and loop.
  - **Fallbacks.** Captions are also a real HTML list, so they are indexable and readable without JS. Reduced motion starts paused. Narrow screens show the mobile still when one exists, otherwise the scaled desktop frames, plus the captions.
- **Waves.** This change ships:
  - the full inventory as pages, with still frames everywhere;
  - 9 animated desktop walks (first-run is three walks against the redesigned setup flow merged from `develop`: pick model, add folder, start session; see task 6.2):
    - First run: pick default model, add folder, start session;
    - Chat: send prompt, slash autocomplete, answer a question;
    - Workspace: pin folder, reorder/group, open folder home.
  - Connect-provider, steer-vs-follow-up and theme switching get still frames, because they cannot be recorded deterministically. Later changes add walks for the other categories.
- **Non-goals** (refused or deferred):
  - Docs inside the dashboard (in-app home/help entry). That host belongs to `add-welcome-tutorial`, which may reuse these frames later.
  - Shipping a static build of the live mock site (real components + hand-written fixtures) as the tutorial format.
  - A dual-backend walk format that runs on both the mock site and the sample dashboard.
  - Animated walks for every entry, or on mobile, in this change.
  - A curated subset without an inventory check.
  - Re-cutting the 8 docs categories, or moving the docs out of `packages/docs-site`.

## Capabilities

### New Capabilities

- `docs-walk-recordings`: recorded, animated end-user walkthroughs. Covers:
  - walk declaration (captioned steps);
  - the test-id drift check;
  - fresh-state recording of each walk with both themes from one state;
  - faithful page state;
  - script-free, scrubbed, LFS-stored frames with size and integrity checks;
  - inert, scaled frame display;
  - the player and its fallbacks (no JS, reduced motion, narrow screens).

### Modified Capabilities

- `end-user-documentation`:
  - the registry may declare walks;
  - capture records frames instead of PNGs, with the plugins its targets need;
  - cutouts become cropped frames;
  - pages show frames matching the active theme and viewport without JS;
  - an inventory check over source screens and `docs/user-features.md`;
  - every registry feature gets a page.
- `marketing-site`:
  - `site/index.html` links to `/docs/` from its always-visible header actions;
  - the deploy requirement's docs check becomes the frame check (frame LFS objects hydrated, `check-frames.mjs`).

## Impact

- **`packages/docs-site`:**
  - `src/docs-registry.ts`: many entries, plus walk, cover and plugin fields.
  - `src/registry-validate.ts`: walk rules, drift check, plugin enablement.
  - `capture/`: frame recording, a fresh harness per seed profile and per walk, theme pairs by colour-scheme emulation, plugin enablement, scrubbing.
  - `scripts/check-frames.mjs` replaces `scripts/check-shots.mjs`.
  - `scripts/check-inventory.mjs` (new).
  - `scripts/csp.mjs` resolves refs into `dist/frames/` but does not parse frame files, because frames carry their own CSP.
  - New capture and walk components, `public/walk-player.js`, `public/frame-fit.js`, and `frames/` (LFS, outside `public/`, copied into `dist/frames/` after the Astro build).
  - Content pages under `src/content/docs/`.
  - `ThemedShot.astro`, `public/screenshots/` and `src/shots-manifest.json` are removed.
- **`site/`:** `index.html` gets the Docs link. `build.mjs` and the CSP pinning are unchanged. `design-scratch/video/hero2/prep-assets.mjs` stops reading `public/screenshots/` (its plates are already committed).
- **CI and repo:**
  - `.gitattributes` moves the LFS rule from screenshots to frames.
  - `deploy-site.yml` hydrates frame LFS objects and runs `check-frames` instead of `check-shots`. The inventory check runs as a report (`continue-on-error`). `qa/tests/docs-capture-*.sh` switch to frames.
  - `packages/shared/src/__tests__/site-deploy-workflow-contract.test.ts` follows the renamed check.
  - The test-id drift check runs in the default test lane.
- **Client:** possibly a few `data-testid` additions where a walk target has no stable hook. Product behaviour is unchanged.
- **Other changes:** builds on the archived `add-end-user-docs`. Related to `add-welcome-tutorial`.
- **Compatibility / rollback:** the docs build changes shape (PNG machinery removed). There are no server, protocol or data changes and no migration. Reverting restores the PNG pipeline and objects from git and LFS history, and removes the landing link.

## Discipline Skills

- `doubt-driven-review`: the walk schema, frame format and inventory maps become a contract that every later wave depends on, so review them before they are fixed.
- `performance-optimization`: frame size budgets for the Pages artifact, LFS volume, and player load cost.
- `security-hardening`: recorded DOM is published publicly. Strip active content, scrub host and harness values behind a denylist gate, and display frames sandboxed and inert within the existing CSP.
- `scenario-design`:
  - player states: play/pause/step/loop, reduced motion, no-JS, narrow screen, theme switch;
  - inventory gaps;
  - recording determinism and per-walk isolation.
