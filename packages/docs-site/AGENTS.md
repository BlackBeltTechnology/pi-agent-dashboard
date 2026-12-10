# DOX — packages/docs-site

End-user guide for pi-dashboard. Astro 7 + Starlight sidecar, `base: "/docs"`, static. Private workspace package `@blackbelt-technology/pi-dashboard-docs-site`; address as `pnpm --filter ./packages/docs-site <script>`. `.github/workflows/deploy-site.yml` builds it and copies `dist/` into `site/dist/docs/` (like `packages/shell` → `/app/`). The landing page (`site/`) stays framework-free. One registry (`src/docs-registry.ts` + per-area fragments `src/features/*.ts`) drives sidebar/pages AND capture. Capture records scrubbed, script-free HTML frames + animated walks into `frames/` (Git LFS); pages show them in inert scaled iframes. See changes: add-end-user-docs, add-public-docs-animated-tutorials. Pipeline + how-to: `docs/docs-site-recordings.md`.

Scripts: `dev`, `build` (= `astro build` → `scripts/copy-frames.mjs dist` → `scripts/csp.mjs dist`), `check-frames`, `check-inventory` (root `tsx`), `capture` (docker; fresh harness per seed profile and per walk), `capture:try` (record stills against a running harness).

| File | Purpose |
|------|---------|
| `.gitignore` | Ignores `dist/`, `.astro/`, `.test-build/`, `.fixture-site/`, `.harness-shared/`, `capture/{out,.harness,.staging}/`. |
| `astro.config.ts` | Astro + Starlight config: `site` `https://pi-dashboard.dev`, `base` `/docs`, favicon, `customCss` `docs-theme.css`, Google Fonts head links, `ThemeProvider`/`ThemeSelect` overrides, sidebar built from `CATEGORIES` × `flattenRegistry().pages`, Pagefind on. |
| `capture/__tests__/lib.test.ts` | L1: `runTarget` still/walk record-then-act, MISSING without frames (X1, E22, E23), `promoteStaged` keeps live tree on failure + GC (E26, E27), `compareInventory` per profile (E28), `launcherInvocation`, `orchestrate` fresh harness per boot / refusal never seeds (E25, X2), plugin gate (X1), `seedMtimes`. |
| `capture/__tests__/plan.test.ts` | L1: `planCapture` boot grouping, walk mobile stills stay in the walk's profile (E24), `profileDefs`, `expectedSessionIds`. |
| `capture/__tests__/scrub.test.ts` | L1: `scrubFrame` strips active content, placeholders, idempotence (E12–E14). |
| `capture/board.mjs` | Seeds the OpenSpec board (changes, groups, specs, archive) into `/fixtures/sample-git` + `/fixtures/openspec-board`; generates into gitignored `capture/.staging/openspec`, ships via `tar --no-xattrs`. |
| `capture/capture.spec.ts` | Playwright recorder for ONE boot (`CAPTURE_BOOT_FILE`): profile-aware session gate, registry targets via a `Driver` over `recorder.ts`, fixed clock, `reducedMotion`, hidden caret/scrollbars, `[[faux:…]]`-free scrub context; writes `capture/out/boot-<n>.json` + `.progress.log`; MISSING leaves `missing-*.png`. Never promotes. |
| `capture/fixtures/manifest.json` | Synthetic sessions (id, name, `ageMs` < 30 days, model, turns). No real session data. |
| `capture/fixtures/plugins.json` | `{ enable: [{ package, env? }], exclude }`: plugins enabled before boot (`PI_E2E_PLUGINS_ENABLED`); an `env` entry gets its own `plugin:<pkg>` profile. Validated by `registry-validate.ts`. |
| `capture/fixtures/sample-git-dirty/` | Uncommitted overlay for the diff/commit shots. |
| `capture/fixtures/sample-git-src/` | Source tree committed into `/fixtures/sample-git` by the seed. |
| `capture/lib.ts` | Capture logic: `Driver` (+ `recordFrame`/`box`), `runTarget` (stills; walks record frame k BEFORE step k's `do`, outcome frame last), `compareInventory`, `gcStaged`/`promoteStaged`/`mergeBootManifests`, `launcherInvocation`, `orchestrate` (fresh harness per boot, teardown always), `ensurePluginsActive`, `pluginMissingRows`, `seedMtimes`. Runs under plain node: value imports use `.ts`. |
| `capture/plan.ts` | Pure `planCapture(registry, profiles, only?)`: one boot per seed profile (its stills) + one per walk; `profileDefs`, `expectedSessionIds`. |
| `capture/playwright.config.ts` | Capture-only Playwright config (`capture.spec.ts`, 1 worker, `PW_E2E_PORT`). |
| `capture/plugins.mjs` | Seeds automations (files) + goals (REST) for `/fixtures/sample-git`. |
| `capture/recorder.ts` | `recordFrames(page, req, opts)`: dark+light frame pair from one state via `emulateMedia`; bakes input/scroll state, canvases, serialises `cssRules` with media resolution, content-addressed `css/`+`assets/`, pinned fonts sheet, then `scrubFrame`. |
| `capture/run.mjs` | `capture` entry: plan → per boot: dedicated harness from `capture/.harness/` (env + `PI_E2E_PLUGINS_ENABLED`), `seed.mjs --profile`, plugin gate (one container restart), `waitSettled`, Playwright (30 min kill), teardown; then merge → `checkFrames` + secret scan → `promoteStaged` into `frames/`; prints the inventory report. `CAPTURE_ONLY=a,b` never promotes. |
| `capture/scrub.ts` | Pure idempotent `scrubFrame(html, ctx)`: strips active content (D7), adds `noindex` + frame CSP + `<body inert>`, applies path/origin/session-id/token placeholders (D10). |
| `capture/seed.mjs` | Seeds the dedicated harness per `--profile` (`default`, `first-run`, `first-run-project`, `plugin:<pkg>`): wait for health, wipe store, fixture sessions relative to a minute-rounded anchor, sample-git history, board + plugins, dirty overlay, `/api/restart`; first-run profiles rewrite `preferences.json` + seed display prefs; writes `capture/.harness/anchor.json`. Never reads host `~/.pi`. |
| `capture/try.mjs` | `capture:try`: record default-profile STILL targets against an already-running seeded harness (`--port`), print OK/MISSING, leave `ok-*.png`/`missing-*.png`; never promotes. |
| `frames/` | Recorded frames (Git LFS; `manifest.json` plain text): `<target>/<viewport>-<theme>-<n>.html`, `css/<sha>.css`, `assets/<sha>.<ext>`, vendored `assets/fonts/*.woff2`. Written only by `capture`. |
| `package.json` | Private package; deps `astro`, `@astrojs/starlight`, `cookie@^2` (nodeLinker hoisted: the prerender bundle under `dist/` must resolve astro's cookie major). |
| `public/favicon.png` | Copy of `site/public/favicon.png`. |
| `public/frame-fit.js` | `'self'` script: refines `--s` to wrapper width / display width for every frame. |
| `public/walk-player.js` | `'self'` player: double-buffered iframes, pointer + caption + ring scaled from the wrapper, 2.5 s/step, 4 s outcome, loop, Pause/Play + step buttons, theme follow, reduced motion, narrow-screen handover. |
| `scripts/__tests__/check-frames.test.ts` | L1: `checkFrames` denylist, CSP, confinement, budgets, integrity, LFS pointers (E15–E19, X3). |
| `scripts/__tests__/check-inventory.test.ts` | L1: `checkInventory` gaps, exclusions, bullet normalisation (E20). |
| `scripts/__tests__/csp.test.ts` | L1: unallowlisted inline script, third-party img/CSS, anchors/Google Fonts allowed, meta first in head (E13); unresolved `/docs/` ref, `frames/` refs resolved without parsing frame files (E15, E32). |
| `scripts/__tests__/harvest-inventory.test.ts` | L1: `harvestInventory` routes/dialogs/settings/plugin pages/commands on fixture trees (E21). |
| `scripts/build-fixture-site.mjs` | Builds scratch `.fixture-site/` (package + fixture pages/frames from `tests/e2e/docs-site/fixtures/`) for the docs-site Playwright fixture project. Never touches real content. |
| `scripts/check-frames.mjs` | `checkFrames({ dir, manifest, budgets })` + CLI (deploy runs it after LFS pull, before the build): sha256 + LFS-pointer + unlisted files, denylist (secrets, abs paths, loopback ports, UUIDs, faux markers), no active content, own script-free CSP, resource confinement, budgets (frame / walk / tree). |
| `scripts/check-inventory.mjs` | `checkInventory`/`harvestInventory` + CLI (root `tsx`): every source screen (routes, `*Dialog`, settings sections, plugin pages, slash commands) must be in a target's `covers` or `src/inventory-exclusions.json`; every `docs/user-features.md` bullet a key of `src/user-features-map.json`. Report only; deploy runs it `continue-on-error`. |
| `scripts/copy-frames.mjs` | `copyFrames(dist, frames)`: bytes copy `frames/` → `dist/frames/` (no-op when absent); build step between astro and `csp.mjs`. |
| `scripts/csp-inline-allowlist.json` | Committed sha256 → reason for every allowed inline script. A new/edited inline script fails the build until added here. |
| `scripts/csp.mjs` | Post-build CSP: allowlisted inline-script hashes, meta first in `<head>`, page-resource origin check, local `/docs/` refs resolve in `dist/` (refs into `dist/frames/` resolved, frame files never parsed). |
| `scripts/serve-dist.mjs` | Static server for `dist/` under `/docs/` (honours `DOCS_DIST`); used by `playwright.docs-site.config.ts`. |
| `src/__tests__/build-output.test.ts` | L1: real `astro build` + CSP: meta first on every page (E14), text-only page has no `<img>` (E9), `Frame`/`Walk` markup, ladders, reveal rules, captions `<ol>`, unknown/incomplete capture fails the build, pointer-text frames build (E29–E31). |
| `src/__tests__/docs-registry.test.ts` | L1: registry invariants, walk rules (E1–E4), test-id drift (E5–E10), plugin enable/exclude (E11), committed registry vs workspace + frames manifest (E6b). |
| `src/__tests__/docs-theme.test.ts` | L1: every `--sl-color-*` in `docs-theme.css` equals its annotated client token (E21). |
| `src/__tests__/frames-layout.test.ts` | L1: pure scale ladder / crop / walk resolution used by `Frame`/`Walk`. |
| `src/__tests__/site-isolation.test.ts` | L1: `site/` stays dependency-free and never references docs-site (E19); frames LFS-tracked, manifest plain, no `public/screenshots` (E34). |
| `src/components/Frame.astro` | `<Frame name alt>`: still/cutout from `frames/manifest.json` as sandboxed inert iframes (`allow-same-origin`, `tabindex=-1`, `title`=alt), per-capture `@container` ladder, theme + viewport reveal without JS; unknown name / missing light mobile frame fails the build. |
| `src/components/Walk.astro` | `<Walk name alt>`: first frame + captions as `<ol>` + `data-walk` payload for `walk-player.js`; mobile still replaces the player on narrow screens when recorded. |
| `src/components/overrides/ThemeProvider.astro` | Pre-paint theme: `pi-theme` (site key, `system` → '') seeds `starlight-theme`, then sets `data-theme`; `<noscript>` system-theme frame reveal. |
| `src/components/overrides/ThemeSelect.astro` | Wraps Starlight `ThemeSelect`; mirrors changes into `pi-theme` (`auto` → `system`). |
| `src/content.config.ts` | Starlight `docs` collection (`docsLoader`, `docsSchema`). |
| `src/content/docs/` | `index.mdx` (landing, category links) + `<category>/<feature-id>.mdx`, one per registry feature (page ↔ feature bijection). |
| `src/docs-registry.ts` | Single source of truth: `CATEGORIES` (8), `FeatureNode`/`ShotTarget` (+`walk`, `seed`, `covers`, `plugin`, `safeCanvases`)/`Step`/`Loc`, `SeedProfile`, core `REGISTRY` + `WAVE2` fragments, `flattenRegistry`, `findTarget`, `targetViewports`, `INTERNAL_CAPABILITIES`. Value imports use `.ts` (plain-node loadable). |
| `src/features/` | Registry fragments, one per area (`access-desktop`, `automation-knowledge`, `extensions-openspec`, `extras-plugins`, `models-settings`, `sessions-chat`, `workspace-git`), `shared.ts` (fixture constants/helpers), `index.ts` (`WAVE2`). Each feature needs its MDX page. |
| `src/frames-layout.ts` | Pure layout: scale ladder, crop offset, `resolveWalk`/`frameCss` shared by `Frame`/`Walk`. |
| `src/frames-manifest-loader.ts` | `loadFramesManifest()`: reads only `frames/manifest.json` (missing → empty; LFS pointer text → throws); never reads frame files. |
| `src/frames-manifest.ts` | Manifest contract: `Box`, `FrameEntry`, `ViewportEntry`, `FrameManifest`, `framePath`, `sortFrameManifest`. |
| `src/inventory-exclusions.json` | `{ inventoryId: reason }`: source screens deliberately not documented, each with a specific reason. |
| `src/registry-validate.ts` | `validateRegistry`: dup names, testid/openVia rules, specs, page↔feature bijection, walk rules, test-id drift (`collectSourceIds`/`loadSourceIds`), plugin enable/exclude (`loadBundledPlugins`/`loadPluginsFixture`). |
| `src/styles/docs-theme.css` | Token map onto `--sl-*` (dark `:root`, light `[data-theme='light']`), fonts, frame/walk/player rules. |
| `src/user-features-map.json` | `{ bullet: featureId \| { exclude: reason } }` for every `docs/user-features.md` bullet. |
| `vitest.config.ts` | Node env; includes `src/`, `scripts/`, `capture/` tests. |
