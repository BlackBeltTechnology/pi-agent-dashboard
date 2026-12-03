# Proposal: play-gated mock player with a step bar, thumbnails and fullscreen

## Why

A mock page with many scripted frames loads the whole app once per pane and starts
every animation at once: the settings redesign (27 mocks) took long to open and kept
the CPU busy. Animations loop forever, Locate runs as two frames (desktop + phone),
reduced motion renders one live pane per step, and pressing Play resizes the page.
Reviewers asked for animations that start only on request, run once, can be scrubbed
step by step like a video, stop when they look away, and keep the layout still.

## What Changes

- **Play gate**: a scripted pane (script frame side or Locate) loads nothing until the
  reviewer clicks its ▶ Play overlay, a bar control or a step segment.
- **Play once**: a started script runs to its last step and rests there; the button
  then reads Replay and starts over. **BREAKING** for reviewers: scripts no longer loop
  by default in the site (headless `mock-check --loops N` still loops).
- **Video-style step bar** replaces Pause / Step forward / Step back: Play/Pause/Replay,
  one segment per step (click plays just that step, earlier steps replay silently on
  fresh fixtures), and a `k/N <caption>` label.
- **Stop on leave**: scrolling the pane off screen by real input (wheel, touch, keys, in
  the page or over any pane), opening another page, or hiding the tab unmounts the pane
  at once and shows the overlay again. A layout shift without input scrolls the
  playing pane back into view instead.
- **One Locate animation**: one Locate frame per mock with a Desktop / Phone switch
  (one pane at a time); `#<id>/locate-phone` opens it on Phone.
- **No per-step pane strips for scripts**: reduced motion no longer renders one live
  pane per step; play is reviewer-initiated, so a scripted frame is always one gated
  pane. Non-scripted `steps` frames keep their side-by-side strip under reduced motion.
- **`steps` players** (`play: true`) start stopped behind the same overlay, play once,
  and a phone player mounts only the shown step's pane.
- **Thumbnails**: `mock-thumbs <mock-id>` (and every passing `mock-check <mock-id>`)
  renders each scripted pane's first state at its final stage size into the build
  cache; the overlay shows it, so Play never resizes the page. Thumbnails of an edited
  mock (changed `mock.tsx`) are ignored until regenerated.
- **Fullscreen**: a ⛶ bar control shows the pane fullscreen, zoomed to fit.
- **Generic imports**: the site derives extra import aliases from the project itself
  (TypeScript `paths`, workspace package names to their source directories), so any
  project's mocks import what the project imports without a hand-written alias list;
  options-file aliases still win.
- Spike: `spike/spike.patch` is the working reference (kept until archive). Not in it:
  thumbnail-as-stage, per-theme and dependency-versioned thumbnails, step-segment and
  Phone deep-link ids, failure Replay, extra leave inputs, fullscreen styles and support
  check, derived aliases, E2E and docs updates (see design.md).

- **ALWAYS follow the mocks**: implementation matches the mocks and the spike exactly; any deviation needs the user's explicit approval (design.md "Follow the mocks").

## Capabilities

### New Capabilities
- `mockup-site-player`: how a reviewer starts, scrubs, stops and enlarges a scripted
  pane — play gate, play once, step bar, stop on leave, thumbnails, fullscreen.

### Modified Capabilities
- `mockup-site-scripted-interaction`: looping/pause/step controls become play-once with
  a seek bar; reduced-motion per-step panes are removed; pre-measuring starts on Play
  and a current thumbnail fixes the stage height up front.
- `mockup-live-component-site`: animated `steps` frames start stopped and play once;
  one Locate frame with a Desktop / Phone switch; one Locate overview card.
- `mockup-site-environment`: import aliases derived from the project, options aliases
  override.

## Impact

- `packages/mockup-loop/site/` (`Site.tsx`, `step-gate.ts`, `pane-runtime.ts`,
  `site.css`, `__tests__/`), `packages/mockup-loop/src/mock-site/` (`plugin.mjs`, `refs.mjs`,
  `__tests__/mock-site-core.test.ts`,
  `headless.mjs`, new `thumbs.mjs`, `thumbs-cli.mjs`, `env.mjs` for derived aliases),
  `packages/mockup-loop/package.json` (`mock-thumbs` bin),
  `packages/mockup-loop/.pi/skills/frontend-mockup-loop/SKILL.md`.
- `tests/e2e/mock-site/` (`mock-player.spec.ts`, `mock-locate.spec.ts`, `mock-site.spec.ts`)
  assume autoplay, looping, loop-count text, step buttons, two Locate frames and
  reduced-motion strips; they move to the new behaviour.
- Package docs: `packages/mockup-loop/README.md` (bins, "looped"),
  `packages/mockup-loop/references/live-mock-site.md` (controls, reduced motion, loop wording).
- No app code (`packages/client|server|shared`) changes. Every project using the mock
  site gets the behaviour; mocks need no edits.
- Requested during `redesign-settings-ux-and-onboarding` review (its proposal points here).

## Discipline Skills

- `performance-optimization` — the change exists to cut page-load requests and CPU;
  measure requests per page before/after.
- `security-hardening` — new `__mock/thumb` file endpoint (LAN mode): filename whitelist,
  no traversal.
- `doubt-driven-review` — the spec removes reduced-motion strips and looping defaults
  other projects rely on.
