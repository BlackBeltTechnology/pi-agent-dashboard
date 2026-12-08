# DOX — packages/docs-site

End-user guide for pi-dashboard. Astro 7 + Starlight sidecar, `base: "/docs"`, static. Private workspace package `@blackbelt-technology/pi-dashboard-docs-site`; address as `pnpm --filter ./packages/docs-site <script>`. `.github/workflows/deploy-site.yml` builds it and copies `dist/` into `site/dist/docs/` (like `packages/shell` → `/app/`). The landing page (`site/`) stays framework-free. One registry (`src/docs-registry.ts`) drives both sidebar/pages and screenshot capture. See change: add-end-user-docs.

Scripts: `dev`, `build` (= `astro build` + `scripts/csp.mjs dist`), `check-shots`, `capture` (docker; dedicated harness).

| File | Purpose |
|------|---------|
| `.gitignore` | Ignores `dist/`, `.astro/`, `.test-build/`, `capture/{out,.harness,.staging}/`. |
| `astro.config.ts` | Astro + Starlight config: `site` `https://pi-dashboard.dev`, `base` `/docs`, favicon, `customCss` `docs-theme.css`, Google Fonts head links, `ThemeProvider`/`ThemeSelect` overrides, sidebar built from `CATEGORIES` × `flattenRegistry().pages`, Pagefind on. |
| `capture/__tests__/lib.test.ts` | L1: `runTarget` MISSING without image (X1), `promoteStaged` keeps live tree on failure (X2), `compareInventory` (X3), `launcherInvocation` cwd/env scrub (X4), `orchestrate` capacity refusal never seeds (X5), `seedMtimes` anchor/30-day guard (E20). |
| `capture/board.mjs` | Seeds the OpenSpec board (changes, groups, specs, archive) into `/fixtures/sample-git` + `/fixtures/openspec-board`; generates into gitignored `capture/.staging/openspec`, ships via `tar --no-xattrs`. Moved from `site/design-scratch/shots/`. |
| `capture/capture.spec.ts` | Playwright capture driver: inventory gate (whole transcript store vs `fixtures/manifest.json`) before any image; every registry target × dark/light × viewport via a Playwright `Driver`; `page.clock.setFixedTime(anchor)`, `reducedMotion`, `animations: "disabled"`, hidden caret/scrollbars, first-launch chooser dismissed; writes `.staging/`, coverage to `capture/out/coverage.json`; MISSING fails; `promoteStaged` + `checkShots` before promotion. `CAPTURE_ONLY=a,b` dev filter never promotes. |
| `capture/fixtures/manifest.json` | Synthetic sessions (id, name, `ageMs` < 30 days, model, turns). No real session data. |
| `capture/fixtures/sample-git-dirty/` | Uncommitted overlay for the diff/commit shots. |
| `capture/fixtures/sample-git-src/` | Source tree committed into `/fixtures/sample-git` by the seed. |
| `capture/lib.ts` | Pure/injectable capture logic: `resolveRoute`/`folderRoute`, `Driver`, `runTarget`, `compareInventory`, `promoteStaged`, `launcherInvocation` (cwd `capture/.harness/`, strips `HARNESS_OVERRIDE_VARS`, `PI_E2E_SEED=1`), `orchestrate` (teardown always), `seedMtimes`. |
| `capture/playwright.config.ts` | Capture-only Playwright config (`capture.spec.ts`, 1 worker, `PW_E2E_PORT`). |
| `capture/plugins.mjs` | Seeds automations (files) + goals (REST) for `/fixtures/sample-git`. Moved from `site/design-scratch/shots/`. |
| `capture/run.mjs` | `capture` entry: boots a DEDICATED harness from `capture/.harness/` (test-up.sh derives project/ports/state from `$PWD`), seeds, runs Playwright, tears down — also on failure. |
| `capture/seed.mjs` | Seeds the dedicated harness: waits for health, wipes the session store, writes JSONL from `fixtures/manifest.json` relative to minute-rounded `RUN_NOW` (mtime = anchor − `ageMs`), re-creates sample-git history with pinned dates, board + plugins, dirty overlay, `/api/restart`; writes `capture/.harness/anchor.json`. `COPYFILE_DISABLE=1` + `--no-xattrs` (no `._*`). Never reads host `~/.pi`. |
| `package.json` | Private package; deps `astro`, `@astrojs/starlight`, `cookie@^2` (nodeLinker hoisted: the prerender bundle under `dist/` must resolve astro's cookie major). |
| `public/favicon.png` | Copy of `site/public/favicon.png`. |
| `public/screenshots/` | Captured PNGs `<viewport>-<theme>/[cutouts/]<name>.png`. Git LFS (`.gitattributes`). Written only by `capture`. |
| `scripts/__tests__/check-shots.test.ts` | L1: per-image/total budget boundaries (E10), LFS pointer / sha mismatch / unlisted PNG (E11), committed tree within budget (P1). |
| `scripts/__tests__/csp.test.ts` | L1: unallowlisted inline script, third-party img, third-party CSS `url()`, anchors/Google Fonts allowed, meta first in head (E13); unresolved `/docs/` ref (E15). |
| `scripts/check-shots.mjs` | Shot check (filesystem only): manifest entries exist, PNG signature (LFS pointer fails), sha256, `PER_IMAGE_BUDGET` 900 KB / `TOTAL_BUDGET` 60 MB (from pilot), no unlisted PNG. `--allow-pointers` for un-hydrated lanes. Run by capture (staged tree) and deploy. |
| `scripts/csp-inline-allowlist.json` | Committed sha256 → reason for every allowed inline script. A new/edited inline script fails the build until added here. |
| `scripts/csp.mjs` | Post-build CSP: allowlisted inline-script hashes, meta injected as first `<head>` child, page-resource origin check (self / Google Fonts hosts; anchors + metadata links exempt; built `.css` `url()`/`@import`), local `/docs/` refs resolve in `dist/`. Reuses `cspHash` from `site/csp.mjs`, not `checkInlineHashes`. |
| `scripts/serve-dist.mjs` | Static server for `dist/` under `/docs/` (used by `playwright.docs-site.config.ts`). |
| `src/__tests__/build-output.test.ts` | L1: real `astro build` (NODE_ENV=production) + CSP: meta first on every page (E14), text-only page has no `<img>` (E9), unknown shot / missing variant fails the build (E8). ~6 s, default lane. |
| `src/__tests__/docs-registry.test.ts` | L1: registry invariants E1–E7 and the committed registry (8 categories, valid). |
| `src/__tests__/docs-theme.test.ts` | L1: every `--sl-color-*` in `docs-theme.css` equals its annotated client token (E21). |
| `src/__tests__/site-isolation.test.ts` | L1: `site/` stays dependency-free and never references docs-site (E19); screenshots LFS-tracked (E12). |
| `src/components/ThemedShot.astro` | `<ThemedShot name alt>`: registry + `shots-manifest.json` lookup, light+dark `<picture>`, mobile `<source media>` when both viewports, CSS reveal by `:root[data-theme]`, no JS; unknown name / missing variant / no alt fails the build. |
| `src/components/overrides/ThemeProvider.astro` | Pre-paint theme: `pi-theme` (site key, `system` → '') seeds `starlight-theme`, then sets `data-theme`. |
| `src/components/overrides/ThemeSelect.astro` | Wraps Starlight `ThemeSelect`; mirrors changes into `pi-theme` (`auto` → `system`). |
| `src/content.config.ts` | Starlight `docs` collection (`docsLoader`, `docsSchema`). |
| `src/content/docs/` | `index.mdx` (landing, category links) + `<category>/<feature-id>.mdx`, one per main registry feature. |
| `src/docs-registry.ts` | Single source of truth: `CATEGORIES` (8, ordered), `FeatureNode`/`ShotTarget`/`Step`/`Loc`, `INTERNAL_CAPABILITIES`, `REGISTRY`, `flattenRegistry`, `findTarget`, `shotFile`. |
| `src/registry-validate.ts` | `validateRegistry` (dup names, testid/openVia rules, empty/unknown/internal specs, page↔feature bijection, `index` exempt), `listContentPages`. |
| `src/shots-manifest.json` | Committed (not LFS): image path → width/height/sha256. Written by capture promotion; read by `ThemedShot` + `check-shots`. |
| `src/styles/docs-theme.css` | Token map onto `--sl-*` (dark `:root`, light `[data-theme='light']`), fonts, `.themed-shot` reveal rules. |
| `vitest.config.ts` | Node env; includes `src/`, `scripts/`, `capture/` tests. |
