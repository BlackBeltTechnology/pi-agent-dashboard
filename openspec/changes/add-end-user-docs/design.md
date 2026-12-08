# Design — add-end-user-docs

## Context

- `site/` is a framework-free static page. Commit `c52745af0` replaced the Astro site. `site/README.md` ("What the swap gave up") calls any framework a re-introduction. `site/build.mjs` copies an allowlist into `site/dist/` and checks refs and CSP hashes (`site/build.mjs:21,57-87`).
- The Pages artifact already composes a workspace package: `deploy-site.yml` builds `packages/shell` and copies it to `site/dist/app/` (`.github/workflows/deploy-site.yml:75-86`). The drift check mirrors the push filter in `SITE_PATHSPEC` (`scripts/site-drift-decision.mjs:21-26`). `packages/shared/src/__tests__/site-deploy-workflow-contract.test.ts:354-357` pins the push `paths` to a hard-coded list. No test compares `SITE_PATHSPEC` with the push filter today.
- The site loads Instrument Sans + JetBrains Mono from Google Fonts (`site/index.html:86-92`, `--sans`/`--mono` at `:120-121`).
- `/app/` (the neutral shell) keeps its device-pairing keyring in origin storage (`packages/shell/src/lib/keyring.ts`). `/docs/` shares the `pi-dashboard.dev` origin.
- `docker/Dockerfile:187` copies `packages/` into the image (context `..`, `docker/compose.yml:15`). `.dockerignore` lists per-package excludes. The repo has no `.gitattributes` and no Git LFS use today.
- Site theme: `data-theme="light"` on `<html>` (dark = attribute absent) and `localStorage['pi-theme']` ∈ `system | light | dark` (`site/index.html:17,1188-1192`). Tokens are `--bg-primary`, `--accent`, … lifted from `packages/client/src/index.css` (`openspec/specs/marketing-site/spec.md`, "Site declares Pi blue design tokens").
- Existing capture: `site/design-scratch/shots/capture.spec.ts` loops `THEMES × VIEWPORTS`. It drives the dashboard theme via the Playwright `colorScheme` context option (`capture.spec.ts:95-108`), which works because the client follows `prefers-color-scheme` by default (`packages/client/src/hooks/useTheme.ts:28,105`). It runs against the docker e2e harness and imports `tests/e2e/helpers`. Shots are imperative `run(page, ctx)` functions keyed to `docs/user-features.md` sections (`scenarios.ts:27-37`). Seeding transplants REAL `~/.pi/agent/sessions` logs (`corpus.mjs:3-11`) via `seed.sh`.
- `site/design-scratch/video/hero2/prep-assets.mjs` consumes `design-scratch/shots/out`.
- Root Playwright: `@playwright/test` 1.62.1 (`package.json:157`), which has `page.clock`, the `reducedMotion` context option, and `screenshot({ animations: "disabled" })`.

## Decision 1 — Starlight sidecar in `packages/docs-site`, composed at `/docs`

New private workspace package `packages/docs-site/`, named `@blackbelt-technology/pi-dashboard-docs-site` (repo convention). Commands address it as `pnpm --filter ./packages/docs-site <script>`. It uses Astro + `@astrojs/starlight`, `output: "static"`, `base: "/docs"`, `site: "https://pi-dashboard.dev"`). Its `npm run build` writes `packages/docs-site/dist/`. In `deploy-site.yml`, after the shell step, a new step builds it and copies it to `site/dist/docs/`, the same pattern as `/app/`.

Why `packages/` and not `site/docs-app/`: `site/` is not a pnpm workspace member and has no dependencies by design. A nested app there would need its own lockfile and install step. A workspace package reuses the root pnpm lockfile, the root Playwright install (the capture driver imports `tests/e2e/helpers`), and the existing shell composition step. The landing page and `site/build.mjs` stay framework-free, so the `marketing-site` requirement "Site builds independently of the main app" still holds.

Rejected: Astro back in `site/` (reverts the swap); a hand-written generator (rebuilds nav, TOC, and search).

Local preview: `pnpm --filter ./packages/docs-site dev` serves `/docs` alone. The composed apex+docs view exists only in the deploy artifact. This is accepted, the same as `/app/` today.

`/docs/` (root) is a real landing page (`src/content/docs/index.mdx`): a category overview linking to each category's first page. Prev/next follows sidebar order. The first page has no prev link and the last has no next link (Starlight default). Every page, stubs included, has at least one `##` heading so the TOC is non-empty.

Docker: `.dockerignore` gains `packages/docs-site/public/screenshots` and `packages/docs-site/capture/fixtures`. The package itself stays in the image so `pnpm install --frozen-lockfile` sees every lockfile importer. Its astro deps are accepted install weight.

## Decision 2 — Theme: token map + `pi-theme` sync

- `src/styles/docs-theme.css` (Starlight `customCss`) maps the site token values onto `--sl-color-*` for `:root[data-theme="dark"]` and `:root[data-theme="light"]`, plus Instrument Sans / JetBrains Mono → `--sl-font` / `--sl-font-mono`, loaded from Google Fonts like the site. Token values are copied from `packages/client/src/index.css`, the same source the site uses.
- Theme sync uses Starlight component overrides, not head-script ordering. An override of Starlight's `ThemeProvider` (the component that sets `data-theme` before paint) reads `pi-theme` first (`system` → OS preference) and falls back to Starlight's stored key. An override of `ThemeSelect` writes the choice to `pi-theme` (`auto` → `system`) on every change, as well as to Starlight's own key. The key names and override slots are confirmed against the installed Starlight version at implementation. Result: one choice persists across the landing page and the docs, with no flash.

## Decision 3 — One hierarchical registry drives pages AND shots

`packages/docs-site/src/docs-registry.ts`:

```ts
type Category = "getting-started" | "sessions" | "chat" | "tools" | "flows"
  | "git" | "openspec-packages" | "mobile-sharing-settings";
interface FeatureNode {
  id: string; title: string; category: Category;
  specs: string[];            // source OpenSpec capabilities (provenance), each must exist under openspec/specs/
  blurb: string;              // non-technical one-liner
  shots: ShotTarget[];
  children?: FeatureNode[];
}
type Loc =
  | { testid: string }
  | { css: string }                          // escape hatch, e.g. ".xterm-screen" (TerminalPaneLayer has no testid)
  | { text: string; regex?: boolean; within?: string }   // within = testid
  | { anyOf: Loc[] };                        // first visible wins
type Step =
  | { goto: string }          // route; placeholders {fixtureGit} {fixtureBoard}; {folder:<abs>:<sub>} → base64url folder route
  | { click: Loc }
  | { fill: Loc; text: string }
  | { type: Loc; text: string }   // focus + keyboard.type (e.g. xterm)
  | { press: string }             // keyboard.press, e.g. "Enter"
  | { waitFor: Loc }              // visible
  | { waitForText: Loc; pattern: string }   // element text matches regex (e.g. shell prompt in xterm)
  | { ensureOpen: Loc; open: Loc }          // click `open` only if `ensureOpen` is not visible (no blind toggles)
  | { scrollIntoView: Loc }
  | { dirty: string };            // idempotent: write a fixed marker into a tracked fixture file
interface ShotTarget {
  name: string;               // unique across registry; output filename stem
  kind: "view" | "component" | "dialog";
  route: string;              // page the target lives on (goto first)
  testid?: string;            // required for component | dialog
  ready: Loc;                 // REQUIRED positive readiness: must be visible before the shot (a dead route renders the empty shell)
  setup?: Step[];             // steps of any kind, run after goto
  openVia?: Step[];           // required for dialog (run after setup)
  viewports?: ("desktop" | "mobile")[];  // default both
}
```

Cross-target harness setup stays in the driver (`capture/harness.ts`), not in the registry: pin the fixture directory, expand the ended-sessions disclosure, the first-launch backdrop locator handler, and the dead-route empty-state guard (`refuseDeadRoute`, `scenarios.ts:67-90`). The `Step`/`Loc` set above is designed to cover the retired `scenarios.ts` shots: terminal (css locator + `waitForText` prompt), knowledge-base (`anyOf`), flows (`scrollIntoView`, regex text), and expand-if-closed toggles (`ensureOpen`). Task 1.2 proves this per shot. A shot that still does not fit gets a new `Step` kind added to this union, never a free-form function. `desktop-app` is Electron-only, unreachable from the docker browser, and is dropped: the Desktop app page is text-only.

- The sidebar is built from the registry: one group per category in fixed order, one page per main feature (`src/content/docs/<category>/<id>.mdx`). Sub-features are page sections.
- A `flattenRegistry()` helper yields (a) the page list and (b) the capture target list. Both the Starlight sidebar config and the capture driver import it, so the two cannot drift.
- A registry unit test (vitest) validates: unique `name`s; `testid` present for `component|dialog`; `openVia` present for `dialog`; `specs[]` non-empty and every entry exists under `openspec/specs/`; no entry in the exported `INTERNAL_CAPABILITIES` denylist (a literal list in `docs-registry.ts`, seeded from the Excluded list below, plus any `*-decomposition` match); every main feature has an MDX page and every MDX page under a category directory has a main feature (`src/content/docs/index.mdx` is exempt).
- `site/design-scratch/shots/scenarios.ts` is retired. Imperative `run()` bodies are translated to `Step[]`. A shot that cannot be expressed declaratively gets a new `Step` kind, not an escape hatch.

## Decision 4 — Capture: registry-driven, synthetic fixtures, deterministic-enough

Driver: `packages/docs-site/capture/capture.spec.ts` (moved from `site/design-scratch/shots/`), with its own `capture/playwright.config.ts` (moved from `shots.config.ts`). It runs via `pnpm --filter ./packages/docs-site capture`, a distinct name, because the root `npm run screenshots` stays pinned to the site driver (`package.json:107`, marketing-site "Root script points at the live driver"). `capture` owns a DEDICATED harness instance. It never attaches to a harness an e2e run may be using. `docker/test-up.sh` derives `COMPOSE_PROJECT_NAME` from `HOST_CWD` (`docker/test-up.sh:23-27`), and `test-up.sh:20` overwrites any caller-supplied `HOST_CWD` with `$PWD`, so `capture` runs `test-up.sh` and `test-down.sh` with cwd = the absolute, gitignored dir `packages/docs-site/capture/.harness/`. That gives a distinct project, ports, and state file (`.pi-test-harness.json` in that dir). It clears inherited port-override env (`test-up.sh:169-178`) and tears down only that project. When the launcher refuses for capacity (two 4 GiB instances on an 8 GiB daemon, `test-up.sh:41-81`), capture exits non-zero with the launcher's message and seeds nothing. It never bypasses the guard or reuses another harness. With the boot flags the plugin surfaces need (`PI_E2E_SEED=1`), it then runs, in order: browser preflight, resolution of that instance's port from its recorded state, seed, capture, and teardown (`docker/test-down.sh`), with teardown also run on failure.

- **Matrix**: every target × `[dark, light]` × its viewports. One browser context per (theme, viewport), with the `colorScheme` option driving the dashboard theme (current mechanism).
- **Kinds**: `view` → `goto(route)` then a viewport screenshot. `component` → `goto(route)` then `getByTestId(testid).screenshot()`. `dialog` → `goto(route)`, run `openVia`, then `getByTestId(testid).screenshot()`. Selector crops, never coordinate clips.
- **Output**: `public/screenshots/<viewport>-<theme>/<name>.png` for views and `public/screenshots/<viewport>-<theme>/cutouts/<name>.png` for component/dialog.
- **Failure policy** (carried over): a target that cannot be reached writes no image and is listed MISSING in a coverage report keyed by registry id. The run exits non-zero when any target is MISSING. For docs this is a gate, unlike the old reporting-only pass.
- **Data isolation**: committed synthetic fixtures in `capture/fixtures/`: session JSONL with fixed ids and names, plus `manifest.json` listing each session id and its age offset; openspec board, automations, and goals fixtures from `board.mjs`/`plugins.mjs`. `capture/seed.sh` empties the container's session store and seeds ONLY the fixtures. Session recency comes from the transcript file mtime (`session-scanner.ts:199`, `derive-ended-at.ts:28-31`), The server ages and archives sessions against its REAL clock (`archiveAfterDays` default 30, `packages/shared/src/config.ts:469`; `session-scanner.ts:383-385,421-441`; `archive-sweeper.ts:75,132-153`), so a fixed past epoch would get fixtures archived. Instead, each run takes one anchor `RUN_NOW` (real time at seed, rounded down to the minute). The seed sets each file's mtime to `RUN_NOW - offset` (`touch -d @<epoch>` in the container), with every offset well under 30 days. The container's `/fixtures/sample-git` is `git init`-ed at boot with unpinned dates (`docker/test-entrypoint.sh:63-68`), so the seed re-creates its history from scratch with `GIT_AUTHOR_DATE`/`GIT_COMMITTER_DATE` = `RUN_NOW - offset` and a fixed author for every commit, including the base. Relative dates are therefore stable; commit hashes and absolute dates differ per run, so shots avoid showing them (fixed terminal prompt, no `git log`). It then restarts via `/api/restart` (current live-container order). Before writing ANY image, the driver lists the isolated harness's whole transcript store on disk (`docker exec … find <sessions dir> -name '*.jsonl'`, which covers both the active and the archived registry, since both derive from it). It aborts if any session id is absent from the manifest or any manifest id is absent. The API is not used for this, because `/api/sessions` and `/api/sessions/archived` are owner-filtered and paginated (`packages/server/src/routes/session-routes.ts:125-188`). All fixture sessions are ended (file-only, no bridge), so no live heartbeat/connection-age labels compare server real time against the frozen browser clock. Removed: `corpus.mjs`, the `ensureGitSession` spawn fallback (`capture.spec.ts:81-84`), and the `Date.now()` dirty marker (`capture.spec.ts:54-55`). No seed or capture step reads the host's `~/.pi`. Images and the manifest are written to a staging dir. `check-shots.mjs` runs against the STAGED tree + manifest, and both are promoted into `public/screenshots/` and `src/shots-manifest.json` only when capture AND the check pass. On failure the previous tree and manifest stay untouched, so stale, removed, or over-budget variants never get published. Alongside, the driver writes `src/shots-manifest.json` (committed, NOT LFS): per image path, width/height and sha256. The coverage report (`coverage.json` + contact sheet) goes to `capture/out/` (gitignored), never under `public/`.
- **Determinism**: `page.clock.setFixedTime(RUN_NOW)` before navigation. This pins browser `Date.now()` to the same anchor the seed used and keeps app timers running; `install` alone would let time advance. Relative labels ("5 min ago") are therefore identical across runs. Also: the `reducedMotion: "reduce"` context option; `screenshot({ animations: "disabled", caret: "hide" })`; an injected stylesheet hides scrollbars; capture waits for settled (non-streaming) state. No region needed a `mask`: the terminal shot uses a fixed prompt and prints no commit hashes; absolute message times follow the run anchor and are accepted as "deterministic-enough".
- **Storage (Git LFS)**: `.gitattributes` tracks `packages/docs-site/public/screenshots/**/*.png` with LFS. `deploy-site.yml` checks out WITHOUT LFS hydration (pointers only). It derives a cache key from the pointer object ids (`git lfs ls-files -l`, which works on pointers), restores `.git/lfs` from `actions/cache`, then runs `git lfs pull --include packages/docs-site/public/screenshots` (downloading only cache misses) before `check-shots.mjs`. Daily drift dispatches therefore re-download nothing unchanged. LFS bandwidth quota exhaustion is an accepted ops risk: `check-shots.mjs` fails the deploy cleanly rather than shipping pointers. Contributors running capture need `git-lfs`. CI test jobs check out without LFS: the docs build and its tests read dimensions from `src/shots-manifest.json` and never decode PNGs. Shots are not byte-identical, so LFS keeps regeneration out of regular history.
- **Size**: desktop `deviceScaleFactor: 2` (keeps hero-plate quality), mobile `2`. Raw Playwright PNGs at 2880×1800 are large. Task 6.6 runs a pilot capture of 5 targets and sets the per-image and total budgets from the measured sizes, capped at 1 MB per image and 120 MB in total. `packages/docs-site/scripts/check-shots.mjs` is filesystem-only and deploy-relevant (hence under `scripts/`, not `capture/`). For every path in `shots-manifest.json`, it checks that the file exists, starts with the PNG signature (so an LFS pointer fails), matches its sha256, and is within budget; it also fails on any PNG not in the manifest. It runs at the end of capture AND in `deploy-site.yml` before the Pages upload.
- **Hero consumer**: `site/design-scratch/video/hero2/prep-assets.mjs:22-45` reads `shots/out/{desktop,desktop-light}/{sessions,chat,diff-commit,openspec,editor}.png`. These are viewport shots, except `openspec`, an 1880×1800 cutout. The script measures dimensions at runtime and cover-fits them. It is re-mapped to `packages/docs-site/public/screenshots/desktop-{dark,light}/`. Each legacy id maps to a named registry target (`openspec` → `cutouts/`), recorded as an explicit map in the script. The runtime measurement and cover-fit are kept.

## Decision 5 — Theme-aware images via `<ThemedShot>`

`<ThemedShot name="session-list" alt="…" />` looks the target up in the registry at build time (kind → `cutouts/` or not; available viewports) and in `shots-manifest.json` (width/height). A registry target with no manifest entry for any theme×viewport variant fails the build. It emits a light and a dark `<picture>` (`loading="lazy"`, explicit width/height). CSS in `docs-theme.css` hides the one that does not match `:root[data-theme]`. No client JS, and no flicker, because `ThemeProvider` sets the attribute before paint. When both viewports exist, a `<source media>` serves mobile below 768px. A single-viewport target uses its one viewport at all widths. An unknown `name` fails the build. `alt` is required (accessibility).

## Decision 6 — Pagefind search at launch

Starlight's built-in Pagefind index builds at `astro build`. Queries run client-side against static index files fetched from `/docs/pagefind/`, with no search API. The search modal inherits the `--sl-*` mapping from Decision 2.

## Decision 6b — CSP on every docs page (same-origin with `/app/`)

Every built docs page carries a `<meta http-equiv="Content-Security-Policy">` as the FIRST child of `<head>`, so it governs Starlight's inline theme script: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval' <sha256 of each inline script>; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'`. `frame-ancestors` cannot be set via meta and is omitted. `wasm-unsafe-eval` is for Pagefind's WASM. A post-build step (`packages/docs-site/scripts/csp.mjs`) runs over `dist/`:
1. **Allowlisted hashes, not auto-trust.** It hashes every inline `<script>` with `cspHash` (imported from `site/csp.mjs:10`) and requires each hash to be in the committed `scripts/csp-inline-allowlist.json`, with a reason per hash. A new or changed inline script fails the build until a human allowlists it. The page CSP lists exactly the allowlisted hashes present on that page.
2. **Injection** of the meta as the first `<head>` child.
3. **Verification** of the final HTML: the meta is present and first; every inline script hash is in that page's policy; and every page-loaded resource is same-origin (relative, `/docs/`, or `https://pi-dashboard.dev`) or one of the two font hosts for stylesheets/fonts. Page-loaded resources are `script[src]`, `link[href]` with rel `stylesheet|preload|modulepreload|icon|manifest`, `img`/`source`/`video`/`audio`/`track` `src`/`srcset`/`poster`, `iframe`/`embed`/`object` sources, `style` attributes, `url()`/`@import` inside inline `<style>`, AND `url()`/`@import` in every built `.css` file under `dist/` (transitively, which covers linked stylesheets). Any other resource-bearing form found fails the build as unsupported. Navigation links (`a[href]`) and metadata links (`rel=canonical|alternate|sitemap`, `og:*`) are not resources and are exempt.
4. **Local references**: every same-origin reference resolves to a file in `dist/` (the same rule `site/build.mjs` applies to its own pages; see the MODIFIED "Return page" delta).

`checkInlineHashes` is NOT reused: it rejects `'unsafe-inline'`, every `<script src>`, and unhashed inline styles (`site/csp.mjs:21-33`), all of which Starlight output needs. Starlight inline styles need `'unsafe-inline'` in `style-src`. This is accepted: style injection cannot reach the keyring.

## Decision 7 — Deploy + drift wiring (MODIFIED `marketing-site`)

- `deploy-site.yml`: add `packages/docs-site/**` to `on.push.paths`; add a build step (`pnpm --filter ./packages/docs-site build`) and a copy into `site/dist/docs/` before the marker step.
- `scripts/site-drift-decision.mjs`: add `"packages/docs-site/"` to `SITE_PATHSPEC`, and guard its CLI entry (`import.meta.url === pathToFileURL(process.argv[1]).href`, the `scripts/spec-collateral.mjs:26` pattern), so tests can import the constant without running `process.exit(main())` (`site-drift-decision.mjs:87-121`). Exclude `packages/docs-site/capture/` from both path sets: capture-driver edits do not change the deploy. The deploy-relevant checkers live in `packages/docs-site/scripts/`, which stays included. `.gitattributes` joins both sets because it changes what the LFS checkout hydrates. `pnpm-lock.yaml` is deliberately NOT added, matching the existing `packages/shell` practice: a lockfile-only Astro/Starlight bump ships with the next docs/site change (recorded trade-off; adding it would redeploy on every dependency bump).
- `site-deploy-workflow-contract.test.ts` gains: docs paths in the push filter; the docs build + copy step ordered after the shell copy and before the marker; `lfs: true` on checkout; the size check before upload. A new assertion imports `SITE_PATHSPEC` and checks it equals the push filter's path set after normalization (`X/**` ↔ `X/`, `!X/**` ↔ `:(exclude)X/`, plain file ↔ plain file). No such pin exists today.
- Prose staleness: the `ci-cd-pipeline` "marketing site stays dependency-free" and `marketing-site` "Performance and accessibility budgets" texts stay TRUE, because `site/` gains no dependency and no bundle; the docs bundle lives in `packages/docs-site`. No delta is needed (recorded decision). Doc prose that lists the deploy path set (`docs/faq.md`, `site/README.md`) is updated in the docs task.
- `marketing-site` "Return page is locked down" says `site/build.mjs` checks local refs in "every shipped HTML page". Composed `/docs/` pages would make that false, so the MODIFIED delta scopes it to pages `site/build.mjs` emits; the docs build checks its own. The root `site/public/sitemap.xml` stays one-`<loc>` (marketing-site "Crawler directive files"). Starlight's own `/docs/sitemap-index.xml` is not linked from `robots.txt` in this change.

Rollback: revert the workflow step and the path entries. The landing page is unaffected because `/docs/` is additive.

## Curated feature registry (draft — populates docs-registry.ts)

Derived from OpenSpec specs; internal/plumbing excluded. ~8 categories.

### Getting Started
- Find & connect to the dashboard (`mdns-discovery`, `server-selector`, `known-servers`)
- First-run setup (`first-run-wizard`, `landing-page-onboarding`)
- Desktop app — text-only, no shots (`electron-shell`, `electron-auto-update`)

### Your Sessions
- Session list & grouping (`session-listing`, `session-grouping`, `collapsible-groups`)
- Status & selection (`session-card-status`, `session-card-selection`)
- Filter & search (`session-list-filters`, `session-search`)
- Rename / resume / fork (`session-rename`, `session-resume`, `fork-from-message`)
- Folders & pinned dirs (`folder-workspaces`, `pinned-directories`, `folder-action-bar`)

### Chat & Prompts
- Live chat view (`chat-view`, `chat-display-preferences`)
- Rich rendering (`markdown-rendering`, `chat-math-rendering`, `mermaid-diagram`, `reasoning-display`)
- Images (`image-paste`, `image-lightbox`, `inline-image-tool-results`)
- Sending prompts (`mid-turn-prompt-queue`, `optimistic-prompt`, `command-autocomplete`, `file-autocomplete`)
- Model & context (`model-selector`, `context-usage-bar`, `token-stats-bar`)
- Interactive dialogs (`interactive-ui-dialogs`, `multiselect-dialog`)

### Tools
- Terminal (`terminal-emulator`, `terminal-viewer-tab`, `inline-terminal`)
- Editor (`internal-monaco-editor-pane`, `editor-pane-chrome`, `open-in-editor`)
- Diff viewer (`file-diff-view`)
- File & preview (`filesystem-browser`, `file-and-url-preview`, `markdown-preview-view`)

### Flows & Subagents
- Launch & manage flows (`flow-card-launcher`, `flow-card-grid`, `flow-controls`)
- Inspect flows (`flow-summary-view`, `flow-agent-detail`)
- Subagents (`subagent-live-timeline`, `subagent-popout-view`, `subagent-stop-control`)
- Automations (`automation-content-view`, `automation-trigger-registry`, `automation-run-lifecycle`)
- Goals (`goals-folder-page`)

### Git & Workspaces
- Branch & git ops (`git-context`, `git-branch-selector`, `git-operations-api`)
- Worktrees & workspaces (`worktree-spawn-dialog`, `split-editor-workspace`)

### OpenSpec & Packages
- OpenSpec view & tasks (`openspec-card-section`, `openspec-task-toggle`, `specs-browser`, `openspec-archive-browser`)
- Packages (`package-management`, `package-search`, `package-install`, `package-update`, `package-remove`)
- Pi resources (`pi-resources-view`)
- Knowledge base (`kb-plugin-folder-section`, `kb-plugin-search`, `kb-plugin-settings`)

### Mobile, Sharing & Settings
- Mobile & PWA (`mobile-resilience`, `pwa-install-prompt`, `pwa-manifest`)
- Share remotely (`qr-code-dialog`, `zrok-tunnel`, `zrok-install-guide`, `trusted-networks`)
- Settings & themes (`settings-panel`, `theme-system`, `theme-gallery`, `global-preferences`)
- Providers & health (`provider-auth-ui`, `provider-connection-test`, `doctor-diagnostic`)

### Excluded (internal — representative)
`event-reducer-decomposition`, `ws-ping-pong`, `extension-rpc-dispatch`, `meta-json-session-cache`, `bridge-heartbeat-watchdog`, `server-startup-node-version-guard`, `in-memory-event-buffer`, `catch-all-event-forwarding`, `spawn-register-watchdog`, `*-decomposition`, persistence/migration internals.


## Seams under test

- **Registry module** — `flattenRegistry()` + registry validation, exercised in vitest (`packages/docs-site/src/__tests__/`).
- **Built docs output** — `packages/docs-site/dist/` (HTML, sidebar, Pagefind index, CSP meta), inspected by a vitest build-output test. The test builds via a `globalSetup` that runs `astro build` once, with output in a temp dir. It builds in its own `beforeAll`; measured ~6 s alone, under the 10 s slow-tier admission bar (`parallel-test-execution`), so it runs in the default lane, without LFS (the manifest supplies dimensions).
- **Docs page in a browser** — `tests/e2e/docs-site.spec.ts`, run by its own `playwright.docs-site.config.ts` (the `playwright.mock-site.config.ts` pattern) and added to the root config's `testIgnore`. It serves the built `dist/` from a local static server and drives it with Playwright (theme sync, `<ThemedShot>` swap, search, CSP violations). It does not use the docker harness.
- **Deploy workflow contract** — `deploy-site.yml` + `SITE_PATHSPEC`, through `site-deploy-workflow-contract.test.ts`.
- **Docs build-check scripts** — `packages/docs-site/scripts/{csp,check-shots}.mjs` export their check functions (taking an HTML/CSS/dir input and returning violations) plus a thin CLI. Tested with crafted inputs in `packages/docs-site/scripts/__tests__/`.
- **Capture orchestration functions** — `packages/docs-site/capture/lib.ts` exports pure functions: `runTarget` (step runner over an injected page), `compareInventory`, `promoteStaged`, `launcherInvocation` (cwd + scrubbed env), `seedMtimes` (`RUN_NOW` anchor). The driver and seed stay thin. Tested in `packages/docs-site/capture/__tests__/`.
- **Repo config files** — `.gitattributes`, `site/package.json`, `site/build.mjs`, `docs-theme.css` vs `packages/client/src/index.css`, read directly by vitest.
- **Capture run** — `pnpm --filter ./packages/docs-site capture` against the docker harness: the coverage report + files on disk.

## Open questions

- Fixture richness per feature: write the minimum that makes each target non-empty, and grow it when a page needs more.
- Final category names/order: validate with one non-technical reader after the first content pass.
