# Design

## Context

See proposal.md (Why). Current state this design builds on (paths cited):

- **Registry** (`packages/docs-site/src/docs-registry.ts`):
  - 8 `CATEGORIES` (`:23-31`) and 33 main features.
  - `ShotTarget` (`:66-82`) has `route`, `testid`, `ready`, `setup`/`openVia: Step[]` and `viewports` (default desktop+mobile, `:34-36`).
  - `Step` (`:47-62`) is `goto | click | fill | type | press | waitFor | waitForText | settle | ensureOpen | scrollIntoView | dirty`.
  - `Loc` forms include `{ testid }`, `{ text, within }`, `{ css: "[data-testid=git-branch-btn] >> nth=0" }` (`:329`) and recursive `{ anyOf: Loc[] }` (`:384`). Template-built test ids exist, e.g. `` `folder-header-cluster-${FIXTURE_GIT}` `` (`:176`).
- **Capture pipeline:**
  - `capture/run.mjs` boots one dedicated harness, and `capture/lib.ts:189` sets `PI_E2E_SEED=1`.
  - With that flag the entrypoint seeds fake Anthropic auth (`docker/test-entrypoint.sh:171-181`), pins `/fixtures/sample-git` (`:457-467`) and sets `spawnStrategy: "tmux"` (`:186`).
  - The entrypoint configures the faux provider `faux/faux-1` (`:204-222`). Faux scenarios are selected by `[[faux:<id>]]` in prompts (`qa/fixtures/faux-provider.ext.ts:57`).
  - `capture/seed.mjs` wipes the session store (`/home/pi/.pi/agent/sessions`, `:36-37`) and writes 5 fixture sessions. It appends to the sample-git README (`:100-116`) and calls `capture/plugins.mjs`, which POSTs goals without clearing them (`:129-135`).
  - `/api/restart` stops only headless processes (`packages/server/src/server.ts:5873`), so tmux sessions survive it.
  - `capture.spec.ts` runs all targets theme by theme, one context per theme, using `colorScheme` emulation (`:124-178`, `:132`). Desktop is 1440×900 (`:46`).
- **Theme:** the dashboard resolves light/dark from preference `system` through `matchMedia("(prefers-color-scheme: dark)")`. It listens for `change` (`packages/client/src/hooks/useTheme.ts:24-34`, `:103-114`).
  - Many components compute theme-dependent output in JS from `useThemeContext()`: `MarkdownContent.tsx:699` (syntax), `RichDiff`, `DiffPanel`, `FilePreviewOverlay`, `MermaidBlock`, `MonacoBuffer`.
  - Others react through a `MutationObserver` (`TerminalView.tsx:170`).
- **Images and deploy:**
  - PNGs in LFS (`public/screenshots/`, `src/shots-manifest.json`, `scripts/check-shots.mjs`), shown by `ThemedShot.astro` in 19 MDX files.
  - `deploy-site.yml:59-61` runs `git lfs pull --include "packages/docs-site/public/screenshots/**"`, then builds, then runs `check-shots`.
  - This order is pinned by `packages/shared/src/__tests__/site-deploy-workflow-contract.test.ts` (E16/E18) and the marketing-site deploy requirement.
  - QA scripts `qa/tests/docs-capture-isolation.sh` and `qa/tests/docs-capture-repro.sh` read `public/screenshots` and `shots-manifest.json`.
- **Docs CSP** (`scripts/csp.mjs:49-53`): `script-src 'self'` plus allowlisted hashes, `style-src 'self' 'unsafe-inline'`, `img-src 'self' data:`, `font-src 'self' https://fonts.gstatic.com` (no `data:`).
  - `processDist` (`:208-245`) parses and mutates every `.html` in `dist/`, fails on a missing `<head>` (`:119,125`), and scans `srcset`/`poster`/inline `url()` (`:151-165`).
  - No CI workflow except `deploy-site.yml` hydrates LFS.
  - `ThemeProvider.astro` sets `data-theme` only by inline script, and `docs-theme.css:40-41` reveals variants only by `:root[data-theme]`.
- **Client routes** use wouter: `useRoute(...)` and `<Route path>` in `packages/client/src/App.tsx`. Plugin overlay routes are `path:` entries in `generated/plugin-registry.tsx`.
  - Shared UI primitives take a `testId="…"` prop that is forwarded to `data-testid`, e.g. `CommitDialog.tsx:98`.
- **Plugins:** bundled plugins are listed at `packages/server/package.json#piDashboard.bundledPlugins`, and `config.json#plugins` keys them by manifest id (`pi-dashboard-plugin.id`).
- **Landing header** (`site/index.html:620-660`):
  - `<nav>` is hidden below 860px (`:206-207`), as is the GitHub button (`:225`).
  - At 390px the row already holds the brand, the theme toggle (~106px), the Discord icon and Install, with no room to spare (`:210-228`).

Decisions taken with the user:
- Keep the 8 categories.
- Replace all PNGs in this change.
- Store frames in Git LFS.
- Enable the plugins the targets need.
- Mobile gets still frames only.
- Capture stays manual, plus a drift check in CI.
- Scrub with placeholders and a denylist gate.
- 8 animated wave-1 walks. Connect-provider, steer and theme switching become still frames.

## Goals / Non-Goals

**Goals**
- Every registry target becomes HTML frames.
- 8 animated walks.
- No PNG machinery left.
- An inventory report against source and `docs/user-features.md`.
- A Docs link on the landing page.

**Non-Goals**
- Pixel-identical frames. Paths, captions and boxes must be stable.
- Blocking deploys on the inventory check.
- Plugins that cannot run in the Linux harness (see D14).

## Decisions

### D1. Frame = standalone script-free HTML with its own CSP, shown in a script-less iframe at its recorded layout width (durable)

**Context.** Frames must:
- render without JS;
- follow the docs theme and viewport;
- isolate dashboard CSS from Starlight's;
- keep recorded coordinates valid;
- stay out of readers' focus order;
- not break the docs build when LFS isn't hydrated.

**Choice.**
- **Frame file.** Each frame is `packages/docs-site/frames/<target>/<viewport>-<theme>-<n>.html` (LFS), kept outside Astro's `public/` so Astro and Pagefind never see it. It holds the captured `<html>` with active content stripped (D7).
  - The recorder writes `<meta name="robots" content="noindex">` and the frame's own CSP meta: `default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:`. It allows no script and permits the `data:` fonts in the KaTeX CSS.
  - `<body>` gets `inert`.
- **Build.** The docs build runs `astro build` (Pagefind runs inside it), copies `frames/` to `dist/frames/`, then runs `csp.mjs dist`.
  - `csp.mjs` resolves refs into `dist/frames/` but parses neither its `.html` nor its `.css`.
  - `build-output.test.ts` E14 skips `frames/`.
  - Frames are validated only by `check-frames` on source (D11), so pointer files in unhydrated checkouts never reach a parser.
- **Embedding.** Pages use `<iframe sandbox="allow-same-origin" tabindex="-1" title="<alt>" loading="lazy">`. With no `allow-scripts`, nothing runs. The inert body makes nothing focusable or clickable, while the iframe itself keeps its accessible name; `inert` is deliberately not put on the iframe, which would drop the name.
- **No reflow.** The iframe is laid out at the recorded size (desktop 1440×900) and scaled with `transform: scale(var(--s))` from `0 0` inside a wrapper with `overflow: hidden`.
- **Scale ladder.** At build time each capture component emits its own `@container` ladder, computed from that capture's display width: the full width, or `crop.w` for cutouts. So `--s` is right without JS for frames and cutouts alike. Cutouts also translate by `-crop.x, -crop.y`.
  - `public/frame-fit.js`, a `'self'` script, refines `--s` to `wrapperRect.width / displayWidth`.
- **Variants without JS.** Both theme frames and both viewport frames (when present) are rendered.
  - Theme reveal is by `:root[data-theme]`, plus a `@media (prefers-color-scheme)` fallback that applies when no `data-theme` is set (JS-less readers).
  - Viewport reveal is by `@media (max-width: 767px)`.

**Rejected.**
- `srcdoc`: page bloat, and an opaque origin breaks `'self'` CSS.
- Shadow DOM: needs JS for stills, and Starlight CSS leaks in.
- `width: 100%` iframes: they reflow and invalidate boxes.
- Frames under `public/`: Astro, Pagefind and `csp.mjs` would parse unhydrated pointer files and fail the default lane.
- Inert on the iframe: it loses its accessible name.

### D2. Walks: captioned steps on `view` targets, record-then-act, required outcome; manifest lists every file and separates crop from focus (durable)

**Context.** Walks are the contract later waves write against.

**Choice.**
- **Schema.** `ShotTarget.walk?: { seed?: SeedProfile; steps: WalkStep[]; outcome: string }`, where `WalkStep = { caption: string; target: Loc; do: Step[] }`. Allowed on `kind: "view"` only. A target owned by a plugin names it in `plugin`, using the package directory name (`flows-plugin`, never the bare `"flows"`/`"subagents"` ids that `scripts/check-flows-boundary.mjs` rejects).
- **Recording.** Per step, capture waits for `target`, records the frame and the target box, then runs `do`. `do` may end with `waitFor`/`waitForText`/`settle` on a settled marker. After the last step it records the outcome frame, captioned with `outcome`.
- **Manifest.** Per target and viewport: `{ width, height, crop?: Box, frames: [{ files: { dark, light }, caption, focus?: Box }] }`, plus a top-level `files: { <path>: sha256 }` covering every frame, stylesheet and asset.

**Rejected.** The mock-site `say/target/act` DSL, which would be a second DSL in the same package.

### D3. Isolation: a fresh harness per seed profile and per walk; theme pairs by flipping the emulated colour scheme in the live page (durable)

**Context.** Walks mutate server, process, filesystem and preference state. Resetting inside one harness leaks:
- tmux sessions survive `/api/restart`;
- sample-git is appended to and never restored;
- goals duplicate;
- `preferences.json` keeps pins and order.

Theme output is partly computed in JS from the resolved theme, so a `data-theme` flip alone produces mixed frames.

**Choice.**
- **Isolation.** `capture/run.mjs` starts a fresh dedicated harness (`test-down` + `test-up` of the capture project, then `seed.mjs --profile <p>`):
  - once per seed profile for that profile's still targets, including mobile stills of walk targets;
  - once per walk.
  Isolation therefore holds by construction, at the cost of longer capture time.
- **Profiles.**
  - `default`: today's 5 sessions, sample-git, board and plugins.
  - `first-run`: no sessions, no pins and no workspaces; auth kept; `displayPrefs` seeded so the first-launch display modal does not open. The profile rewrites `preferences.json`, removing the boot-time pin from `test-entrypoint.sh:457-470`, then calls `/api/restart` so the server re-reads it. Its session-id gate expects an empty manifest.
    - "Create first project" uses the Landing "Project name" field, which needs no folder browsing.
  - `first-run-project`: like `first-run`, plus one created and pinned project, for "start first session".
  - Plugin profiles: a plugin whose fake needs boot-time env (for example `PI_CHAT_GATEWAY_FAKE`, which also seeds an `E2E Workspace`) gets its own profile, used only by that plugin's targets. Its fixtures therefore never leak into `default` frames.
  - Chat walks start a new session, which gets the harness default model (`defaultProvider: "faux"`, `defaultModel: "faux-1"`, `docker/test-entrypoint.sh` settings seed). They never resume seeded sessions, whose models are not registered faux ids.

- **Theme pairs.**
  - Every context runs with the dashboard preference `system`.
  - For each frame the recorder calls `page.emulateMedia({ colorScheme: "dark" })`, waits for a settled render (two animation frames plus `settle`), snapshots, then repeats with `"light"`, then restores.
  - `useTheme` listens for the `change`, so every `useThemeContext()` consumer and `MutationObserver` reacts in the same application state.
  - Walks may not touch the theme control (registry test).

**Rejected.**
- Resetting inside one harness: the leaks listed above.
- Flipping `data-theme` directly: JS-derived colours stay in the old theme.
- Replaying each walk per theme: two runs could diverge.

### D4. Inventory = source harvest plus two committed maps, reported, never gating deploys or capture (durable)

**Context.** "All screens" must stay true as features ship, without blocking unrelated PRs.

**Choice.** `scripts/check-inventory.mjs` harvests ids:
- client routes from wouter `useRoute("…")`/`<Route path="…">` anywhere in `packages/client/src` (for example `lib/nav/useArchiveRoute.ts`), plus `generated/plugin-registry.tsx` entries with slot `shell-overlay-route` from non-fixture plugins (API routes and `demo-plugin` are excluded);
- `*Dialog.tsx` components (tests excluded);
- settings section ids;
- pages contributed by bundled plugins;
- registered slash commands.

Each id must be in some target's `covers` or in `src/inventory-exclusions.json` (`{ id: reason }`). Every normalized `docs/user-features.md` bullet must be a key in `src/user-features-map.json` (`featureId | { exclude: reason }`). Stale keys are reported. The standalone run (TypeScript, via the root `tsx`, so it can import the registry on the workflow's Node 22) exits non-zero on gaps. Capture prints the report and does not fail on it, and `deploy-site.yml` runs it `continue-on-error`.

The term "coverage report" stays reserved for capture's existing MISSING report (`capture/out/coverage.json`).

**Rejected.**
- Fuzzy matching: nondeterministic.
- Gating capture or the default lane on bullet wording.

### Other decisions (one line each)

- **D5. Player.** `public/walk-player.js` is an external `'self'` module. It:
  - double-buffers two iframes;
  - scales pointer and ring from the wrapper's `getBoundingClientRect().width / displayWidth`;
  - swaps the theme set at the same step via `MutationObserver` on `html[data-theme]`;
  - holds each step 2.5 s and the outcome frame 4 s (pointer travel included), then loops;
  - starts paused under reduced motion.
  Below 768px it hands over to the mobile still only when one exists; otherwise it keeps playing the scaled desktop frames.
- **D6. Page state.** Before serializing, the recorder:
  - bakes input `value`, textarea text, `checked` and `selected` into markup;
  - replaces canvases with a neutral same-size placeholder unless the target lists the canvas test id in `safeCanvases`, in which case it becomes `<img src="data:…">`.
  - **Scroll.** For every element with a non-zero scroll offset, the recorder wraps its children in a `div` translated by `-scrollLeft, -scrollTop` and sets the element to `overflow: hidden`. The frame then shows the scrolled view without JS, and recorded boxes stay valid.
- **D18. Pinned fonts.** Inter and JetBrains Mono (OFL) are vendored as `frames/assets/fonts/*.woff2`. A pinned sheet `frames/css/fonts.<sha>.css` maps the client's UI and monospace stacks to them. The recorder injects the same sheet (`page.addStyleTag`) before recording, so capture layout equals reader layout, and every frame links it first.
- **D19. Media resolution.** While serializing sheets, the recorder evaluates `@media` blocks whose conditions use `hover`, `any-hover`, `pointer`, `any-pointer`, `prefers-color-scheme` or `prefers-reduced-motion` with the page's `matchMedia`. Matching blocks are unwrapped and the others dropped. Width queries stay, since the iframe keeps the recorded width.
- **D7. Stripping.** Removed or neutralized:
  - `<script>`, `<noscript>`, `<iframe>`, `<object>`, `<embed>`, `<base>` and `meta[http-equiv=refresh]`;
  - every `on*` attribute, `form[action]` and `[formaction]`;
  - `javascript:` URLs; anchor `href` values are rewritten to `#`;
  - every `<link>` and inline `<style>` (their rules live in the serialized sheets, D8), except the rewritten stylesheet links;
  - SVG `<use href>` references are inlined as the referenced symbol content, because the frame CSP's `default-src 'none'` blocks external `<use>`.
- **D8. CSS.** For each sheet in `document.styleSheets`, the recorder serializes `cssRules` (this captures CSSOM inserts) plus `adoptedStyleSheets`. Each sheet becomes a content-addressed `frames/css/<sha>.css` linked in document order, preserving the cascade, `@layer`, `@property` and `@font-face`. Promotion garbage-collects unreferenced sheets and assets in the staged tree.
- **D9. Assets.** Rewritten to `frames/assets/<sha>.<ext>`: `url()` in sheets and inline `style`, `img[src|srcset]`, `source[src|srcset]`, `video[poster]`, SVG `image` `href`. Remote and `blob:` URLs become a neutral `data:` placeholder.
- **D10. Scrubbing.** Values come from the harness run context:
  - origin and ports → `http://dashboard.local`;
  - `/home/pi` → `~`;
  - mounted `HOST_CWD` → `~/Projects/<basename>`;
  - `/fixtures/<name>` → `~/Projects/<name>`;
  - `/tmp/…` → `~/tmp`;
  - fixture session ids → `session-N` in fixture order, and walk-created ids → `new-session-N` per walk;
  - `[[faux:…]]` markers removed;
  - token values from the seeded `auth.json`, the model-proxy key and chat-gateway fakes → `•••`.
  This is the pure `scrubFrame(html, ctx)`.
- **D11. `check-frames`.** Runs on `packages/docs-site/frames` and the manifest. In deploy it runs after `git lfs pull` and before the docs build. It checks:
  - every listed file (frames, sheets, assets) for sha256 match and LFS pointers, plus any unlisted file;
  - the denylist:
    - JWT, `sk-[A-Za-z0-9_-]{20,}` (not placeholders like `sk-...`), `ghp_`/`gho_`/`github_pat_`, `AKIA`, `AIza`;
    - `/Users/`, `/home/`, `/fixtures/`, `/tmp/`;
    - `(localhost|127\.0\.0\.1|0\.0\.0\.0):\d+`;
    - a UUID pattern (session ids are scrubbed to `session-N`);
    - the proxy-key prefix and `[[faux:`.
    At capture time it also checks the run's exact secret values from `capture/.harness/` (seeded tokens, `HOST_CWD`), which are never committed;
  - forbidden content per D7;
  - frame CSP present and script-free;
  - resource confinement and `noindex`;
  - budgets: initially 300 KB per frame, 3 MB per walk and 80 MB total, calibrated after the first run.
- **D12. Search.** Starlight bodies carry `data-pagefind-body`, so frame documents are skipped. Captions live in page bodies and are indexed.
- **D13. Drift check.** `registry-validate` walks every `Loc`, recursively including `anyOf`, in targets, `ready`, `setup`/`openVia`/`do` steps and walk targets. From each it extracts test-id tokens (`testid`, `within`, `css` `[data-testid=…]`). Each token must match a `data-testid=` value or `testId=` prop value, literal or template prefix, in non-test `packages/*/src/**` files. Default vitest lane.
- **D14. Plugins.** `capture/fixtures/plugins.json` holds `{ enable: [{ package, env? }], exclude: { package: reason } }`, applied by the existing `capture/plugins.mjs`.
  - Each package maps to its manifest id (`pi-dashboard-plugin.id`) to write `config.json#plugins`. `env` faucets (`PI_BROWSER_RELAY_FAKE`, `PI_CHAT_GATEWAY_FAKE`) go to the harness at boot.
  - The registry test requires every entry in `piDashboard.bundledPlugins` that contributes a page or settings claim to be enabled or excluded, and every plugin-page target's plugin to be enabled.
  - Enablement is written into the profile's harness before boot: `config.json#plugins` and env faucets. If a plugin still fails to activate across `/api/restart`, its profile restarts the container.
  - Plugins whose backing service is absent in the harness (`obs-studio-plugin`, `google-plugin`, `gmail-plugin`, `system-one-plugin`, `apple-tools`) are captured in their reachable unconfigured or disconnected state. Their docs pages explain setup from that state.
  - `exclude` is kept for a plugin whose page cannot render at all. Each entry is reported for review in the PR.
  - The registry test resolves plugin packages present in the workspace only, so `scripts/make-removal-tree.mjs` (flows and subagents removed) still passes.
- **D15. Wave-1 walks** (desktop, 8):
  - First run (`first-run`): create first project, start first session.
  - Chat (`default`): send a prompt and see the reply (faux), slash-command autocomplete, answer an agent question.
  - Workspace (`default`): pin a folder, reorder/group sessions, open folder home.
  - Still frames: connect provider, steer vs follow-up, theme switch.
- **D16. Landing link.** `<a class="btn btn-ghost ic" href="https://pi-dashboard.dev/docs/" aria-label="Docs">` with a book icon and a `lbl` span "Docs", placed before Discord. The absolute URL means `site/build.mjs` treats it as external.
  - `.tt` gets `flex-shrink: 0`: today it has `overflow: hidden` and shrinks to 2px when crowded (`site/index.html:573`).
  - The Docs label sheds like Discord's.
  - Below 480px the Discord icon hides. Discord stays linked elsewhere on the page, or the task adds it to the footer.
  - `shoot.mjs --audit` gains a check that `.tt` keeps its intrinsic width, because its own `overflow: hidden` masks the clipping from the existing overflow checks. All audited widths pass, including 360/390.
- **D17. LFS and PNG removal**, after every `ThemedShot` use is migrated:
  - delete `public/screenshots/`, `src/shots-manifest.json`, `ThemedShot.astro`, `scripts/check-shots.mjs` and its tests, and the `check-shots` script;
  - move the `.gitattributes` LFS rule to `packages/docs-site/frames/**`;
  - in `deploy-site.yml`, change the `git lfs pull --include` glob to frames and run `check-frames` before the docs build;
  - update `site-deploy-workflow-contract.test.ts` (E16/E18), `site-isolation.test.ts` (E12), `qa/tests/docs-capture-isolation.sh` and `qa/tests/docs-capture-repro.sh`;
  - stop `site/design-scratch/video/hero2/prep-assets.mjs` reading `public/screenshots/` (its plates are committed under `assets/`).

## Seams under test

- `validateRegistry` (existing): walk rules (view-only, outcome, captions, theme-control ban), plugin enable/exclude, drift (D13). Catches schema and drift errors. Misses runtime visibility.
- `runTarget` / `Driver` in `capture/lib.ts` (existing): record-then-act, outcome frame, MISSING, theme pair via `emulateMedia`, `promoteStaged` keep-last-good. Misses visual quality.
- `orchestrate` in `capture/lib.ts` (existing): a fresh harness per profile and per walk, teardown always. Misses container-internal leaks the fresh boot already prevents.
- `scrubFrame(html, ctx)` (new; pure, so scrubbing is unit-testable without docker): D7 stripping and D10 placeholders. Misses values outside the context and denylist.
- `checkFrames({ dir, manifest })` (new; replaces `checkShots`): integrity of every file, denylist, CSP, confinement, budgets. Misses leaks the denylist does not name.
- `checkInventory({ inventory, registry, exclusions, featuresMap, bulletsMd })` (new; pure core of D4, harvest separate): gaps and stale keys. Misses screens the harvest cannot see.
- Built docs output (existing `src/__tests__/build-output.test.ts`): iframe attributes, per-capture ladder CSS, no PNG references, unknown capture fails the build, captions as `<ol>`, theme/viewport reveal and the no-`data-theme` fallback, build succeeding with pointer frames.
- Docs-site Playwright lane (existing `tests/e2e/docs-site/docs-site.spec.ts`): player behaviour, keyboard, theme swap, reduced motion, no-JS, narrow screen with and without a mobile still, scaled pointer, Tab skipping frames, caption search; plus recorder state baking, scroll baking, font pinning, media resolution and theme-pair behaviour against a fixture page.
- `site-deploy-workflow-contract.test.ts` (existing): LFS include glob for frames, `check-frames` before the docs build.
- `harvestInventory(root)` (new; pure over a source tree, so the harvest heuristics are testable on fixtures): route, dialog, settings, plugin-page and command extraction. Misses source idioms not in the fixtures.
- `planCapture(registry, profiles)` (new; pure, so boot ordering and profile assignment are testable without docker): harness boots per profile and walk, mobile stills in the walk's profile. Misses runtime boot behaviour.
- `compareInventory` in `capture/lib.ts` (existing): session-id gate per seed profile. Misses non-session state.
- Site contract tests (existing `packages/shared/src/__tests__/site-seo-contract.test.ts` style, plus `packages/docs-site/src/__tests__/site-isolation.test.ts`): Docs link markup, `.tt` no-shrink rule, site build independence, frames LFS-tracked. Misses rendered layout.
- `scripts/check-flows-boundary.mjs` (existing test `scripts/__tests__/check-flows-boundary.test.mjs`): registry `plugin` values never use bare `"flows"`/`"subagents"`. Misses other boundary rules.
- `site` audit (`shoot.mjs --audit --links`, existing): Docs link visible, no header overflow at audited widths, link resolves.

## Risks / Trade-offs

- [Pinned fonts make frames look slightly different from a reader's own dashboard] → Accepted. Layout fidelity and valid boxes matter more than matching the reader's system font.
- [Capture time grows: one harness boot per profile and per walk (~10 boots)] → Accepted for a manual, occasional command. `CAPTURE_ONLY` still narrows to chosen targets.
- [A theme-dependent component ignores `prefers-color-scheme` changes] → The Playwright fixture test asserts a code-block colour differs between the pair. A component that fails it is fixed in the client or noted as a known still-only limitation.
- [Heuristic harvest misses or over-reports] → An exclusion list with reasons, and the check is a report.
- [Frames lag the UI between manual captures] → The drift check fails CI when a target test id disappears.
- [Template-prefix matching is loose] → Accepted. The prefix must be a real template in source.
- [Faux streaming is not stable mid-stream] → Steps settle before the next record. Steer stays a still frame.
- [`allow-same-origin` with a surviving script] → Stripping, `checkFrames`, the frame's own CSP and the sandbox are four independent layers.
- [LFS volume per capture] → The trade-off the user chose, capped by budgets.
- [Replacing all PNGs in one change] → PNG removal is the last group, after build tests prove no PNG reference remains.

## Migration Plan

1. Registry and walk schema, drift check.
2. Scrub and frame check.
3. Frames recorded and shown alongside PNGs, then pages switched.
4. Player and walk recording with per-walk harnesses.
5. Wave-1 walks.
6. Inventory check.
7. Full inventory.
8. Landing link.
9. LFS switch and PNG removal.

Rollback: revert. History keeps the PNG pipeline and objects. No server or data impact.

## Open Questions

- Final budget numbers (D11) after the first full run. Tuning them changes no spec or task.
