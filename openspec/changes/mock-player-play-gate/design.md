# Design: play-gated mock player

Reference implementation: `spike/spike.patch` (applies cleanly on `f9ae83457`). It was
written and browser-checked during the settings review, then backed out so it lands
through this plan. Build from it; do not re-derive.

## Follow the mocks (always)

The mocks are the source of truth. Every implementation step SHALL match what the mocks
under `openspec/changes/redesign-settings-ux-and-onboarding/mockups/` show and how they
behave in the mock site, and the reference behaviour in `spike/spike.patch`. When code,
spec text and a mock disagree, the mock wins; a deviation needs the user's explicit
approval first, never a silent choice. Verify each task against the mocks in the
running mock site before ticking it.

## Current behaviour (cited)

- Every scripted pane mounts its iframe when scrolled near and autoplays:
  `PaneFrame` `packages/mockup-loop/site/Site.tsx:310`, near-mount observer `:325`,
  shell posts `mkHidden` / `mkPause:false` on ready `:343-344`, off-screen hold observer `:366`.
- Scripts loop forever unless `loop: false`: `packages/mockup-loop/site/pane-runtime.ts:187`, gate `loop` `:196`.
- Step controls are Pause + ◀ / ▶ (`stepBy`, `packages/mockup-loop/site/Site.tsx:375`, markup `:391-392`)
  over `StepGate.step(dir)` (`packages/mockup-loop/site/step-gate.ts:110`).
- Locate renders one `LocateView` per kind (desktop + phone):
  `packages/mockup-loop/site/Site.tsx:618`, `:447`; reduced motion renders one pane per
  step (`:466`), and `ScriptStrip` (`:162`) does the same for script frames. These are
  the only elements carrying `r-…/step-<k>` ids today.
- Deep links resolve the deepest existing `r-<ref>` element: `packages/mockup-loop/site/Site.tsx:536`.
- `steps` players autoplay on a 2.5 s interval: `Player` `packages/mockup-loop/site/Site.tsx:76`, `:80`, `:83`.
- Mock-only aliases come only from the options file, returned by the plugin's
  `config()` (`packages/mockup-loop/src/mock-site/plugin.mjs:92`, `:103`); Vite merges a
  plugin's `config()` aliases IN FRONT of the existing ones (`mergeAlias(a, b)` →
  `[...b, ...a]`, `node_modules/vite/dist/node/chunks/dep-Dm0c1Wj2.js:7302-7308`), so
  options aliases already win over the app's today (`env.mjs:225-226` merges only plugins).

## D1 — Gate = do not mount

A scripted `PaneFrame` keeps `on=false` until Play / a segment is clicked; no iframe
exists before (spike: `live = !isScripted || on`). Unmounting is the stop: no pause
state to leak, zero CPU and zero requests for unplayed panes. Iframe `src` adds
`&mkOnce=1`. Switching the Locate Desktop/Phone view re-keys the pane (unmount → overlay).

## D2 — Play once via the runtime, not the shell

`mkOnce=1` (or `loop:false`) → one loop, gate `loop:false`, `hold` at N
(`pane-runtime.ts`). Headless `mkLoops=N` keeps looping, so `mock-check` / `mock-video`
are unchanged. Without a thumbnail the runtime measures first, then `reset()` remounts
and plays visibly from step 1 (spike: `if (i > 0 || measure) await reset()`): the
measuring run never consumes the play. With a thumbnail the shell passes
`&mkStageH=<h>`: the runtime skips `measureStage` and posts `mkStage` = h at once.

## D3 — Seek = rewind + one released step

`StepGate.seek(j, play?)`: held → reject `Rewind(j-1)` now; otherwise the next `wait`
rejects it (a segment clicked mid-step acts after that step). After `playLoop`'s silent
replay to `j-1`, the landing `wait` releases step j once; paused → holds after it,
`play` → runs on. Replay = `seek(1, true)`. The runtime posts `mkAt {k}` before each step
and at the end; the bar renders from it. A segment clicked before mount is queued and
sent on `mkReady`. After a failed run the gate is stopped: Replay / a segment re-keys
the iframe (fresh document) with the seek queued. Extract the seek branch of `wait`
into a helper (Biome complexity limit 15). Bar: fixed one-line height, label ellipsized.

## D4 — Stop on leave, never on layout shift

`useStopOnLeave(ref, active, stop)`: IntersectionObserver; off screen AND reviewer
input since activation → stop; off screen without input → `scrollIntoView({block:"nearest"})`
(panes above finished loading and grew; spike finding: without this a pane was pushed
away and stopped within 2 s). Input = trusted `wheel`, `touchmove`, `keydown`,
`pointerdown` (covers scrollbar drag: the event targets the root element), and
`hashchange` (reference links). Panes forward trusted input to the shell as `mkInput`
(an event over an iframe never reaches the parent window). `visibilitychange` hidden →
stop. Shared by `PaneFrame` and `Player`. The shell's `scrollIntoView` is a top-page
action, outside "A pane never scrolls the reviewer's page" (pane-internal calls).

## D5 — One Locate frame, ids where links land

One `LocateView` per mock, Desktop / Phone switch (`aria-pressed` buttons), one
`PaneFrame` keyed by kind; the active pane carries `r-<id>/<kind>/proposed`. The hash
parser (`parseRef`, not a substring test) selects Phone for any `locate-phone` reference,
on load and on every `hashchange`. Each step-bar segment carries
`r-<id>/<frame|kind>/<side>/step-<k>`; deep links scroll to and flash it without
starting the pane. Overview: one `L` card with a `+ phone` chip. `steps` players with
phone steps load only the shown step's static pane (static content, not an animation).

## D6 — Thumbnails

- **Thumbnail = stage.** When a current thumbnail exists the pane's stage is its
  height (D2 `mkStageH`); no live pre-measure, so no 938 vs 970 px mismatch (spike
  finding: top-level vs embedded `stageHeight` differ by 32 px). Growth stays only for
  live content taller than the stage.
- Runtime `mkThumb=1`: `measureStage`, remount at step 0, publish `window.__mkThumb={h}`.
- **Same harness as live**: the generator opens the shell, inserts an iframe of width W
  and height h (start 240) with `?pane=<spec>&mkThumb=1`, reads `__mkThumb` from the frame,
  sets the iframe height to it and reloads, until two runs agree (max 4, the spike's
  convergence loop), then screenshots the iframe element. Test: thumbnail h equals the
  embedded stage after step 0 and after the tallest step. Rendered with Highlights off.
- Generator (`thumbs.mjs` `makeThumbs`, needs a running site, `--url` default 5299,
  exits non-zero naming the URL when none answers): specs + widths from the section's
  `data-mk-thumbs` (`[[spec, width]]`), concrete themes from the site config
  (`system` resolves to its dark/light ids); for each pane × theme one page at that
  width with the theme stored first; it records every project file the page loaded
  (Playwright `request` URLs under `/@fs/` or the root, mapped to paths) as `deps`.
  Writes `<file>.png` + `<file>.json {spec, theme, w, h, deps:[{path, mtimeMs}]}`.
  Dependency URLs: strip the site base and the query string, map `/@fs/<abs>` and
  `/<root-relative>` to files, drop `node_modules` and the Vite deps cache.
- File name = base64url(`spec|theme`) + `.png` (unique, pattern `^[A-Za-z0-9_-]+\.png$`).
- Current = every `deps` file exists with the recorded mtime (plugin checks on index
  requests), and width + theme match. Not current → no image, page problem `NO THUMBNAIL <spec>`.
- Shell fetches `GET __mock/thumbs?mock=<id>` (index `{spec:{theme:{w,h,url}}}`, current
  only) BEFORE it first renders that mock's section, so first paint has final heights.
  The plugin caches each mock's index and drops it on any Vite watcher change, so a page
  open costs no `stat` storm. The `system` theme resolves through `prefers-color-scheme`
  to its dark / light thumbnail.
- `GET __mock/thumb/<name>`: query stripped, one decoded segment (a malformed `%`
  sequence → 404, never 500), matches the pattern, no `..`,
  `path.resolve` stays inside the thumbs dir, `lstat().isFile()` (no symlinks), else
  404 without reading. `cache-control: public, max-age=31536000, immutable` (URL carries
  `?v=<max mtime>`). Images load only for panes near the viewport (same lazy observer).
- `mock-check <mock-id>` renders thumbnails after passing loops unless `--no-thumbs`;
  a thumbnail failure is printed as a warning naming the pane (exit code unchanged) and
  is fatal only with `--strict-thumbs`; total thumbnail budget 180 s.
- Budget: opening a mock page loads 0 pane documents for scripted panes; requests on
  open for the 27 settings mocks (task) are measured before/after and must drop.

## D7 — Fullscreen

`useFullscreen(wrap)`: control shown only when `document.fullscreenEnabled`; ⛶ toggles
`requestFullscreen` on the pane wrapper. In fullscreen the pane drops the column scale
(`useFit`) and gets CSS `zoom = min(0.96·innerW/(W+2), (innerH−72)/(h+2))` from its own
layout size W×h. Styles for `.mk-fs`, `.mk-fs-box`, `.mk-thumb-cover`, `.mk-play-thumb`
(overlay translucent over the image; `background-size: 100% 100%` so a scaled Locate
placeholder fits).

## D8 — Derived aliases (generic imports; not in the spike)

Never drop entries other plugins add (object-form entries with `customResolver`
survive). Final first-match order: options aliases, the app build config's aliases,
other plugins' entries, TypeScript paths. Implement it with a `config(cfg)` hook with `enforce: "post"` that MUTATES `cfg.resolve.alias`
(normalized to array form) to `[options, ...existing-without-options, tsPaths]` instead
of returning aliases (a returned list would be merged in front, putting TS paths before
the app's). Test: one key defined as options alias, app alias and TS path → options
target; app vs TS path → app target.
- TypeScript `paths` come from the app config's nearest `tsconfig.json`, following
  `extends` (relative or package) and `references` (e.g. `tsconfig.app.json`), JSONC
  tolerated; targets relative to `baseUrl`, else to the config that declares `paths`;
  `"x/*"` → prefix alias, exact keys → exact alias, catch-all `"*"` skipped, first
   target that exists.
Workspace packages are NOT aliases: a `resolveId` fallback in the mock-site plugin runs
after normal resolution (`this.resolve(id, importer, {skipSelf:true})` returned null)
and maps `<name>/<sub>` into the package directory only when that file exists (with the
build's extension probe). Packages come from `pnpm-workspace.yaml` `packages:` and/or
`package.json` `workspaces`, patterns `dir/*` / `dir/**` expanded with `readdirSync`, `!`
negations honoured. A subpath the package's `exports` resolve keeps resolving through
`exports`; the bare name and `<name>-x` are untouched.
Log the derived entries once on start. No project-specific names in the package.
The dashboard's own `mockups/mock-site.config.ts` aliases stay.

## D9 — Unchanged on purpose

- `loop: false` stays accepted; in the site it equals the default play-once, and headless
  `mkLoops=N` ignores it as before (loops N times).
- `?pane=<spec>/step-<k>` documents (run silently to k and stop) stay for headless use.
- `NO PHONE LOCATE` keeps its token; specs elsewhere saying "phone Locate frame" now mean
  the Locate frame's phone walk.

## Risks

- Reviewers who relied on autoplay or reduced-motion strips lose them; Play is one
  click and user-initiated motion meets WCAG 2.3.3.
- E2E specs encode the old behaviour and move with this change
  (`tests/e2e/mock-site/mock-player.spec.ts`, `mock-locate.spec.ts`, `mock-site.spec.ts`).
- A fresh clone has no thumbnails until `mock-check` / `mock-thumbs` runs; the page says
  so with `NO THUMBNAIL`, and panes fall back to measuring (one resize on Play).
