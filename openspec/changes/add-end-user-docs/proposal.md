## Why

pi-dashboard ships ~40 user-facing features but has no end-user guide. Today there is the marketing landing page (`site/`), the engineering `docs/` tree, a flat curated list (`docs/user-features.md`), and hundreds of OpenSpec capabilities. None of these teaches a non-technical person how to *use* the dashboard. Users find features by accident. A categorized, searchable guide with screenshots closes that gap.

## Why now

The building blocks already exist. `site/design-scratch/shots/` already captures feature-keyed screenshots in desktop+mobile × dark+light against the docker e2e harness (`docker/test-up.sh`). The neutral shell already shows the pattern for composing a workspace package into the Pages artifact (`packages/shell` → `site/dist/app/`). The client already carries hundreds of `data-testid` hooks. Every release that ships without docs widens the gap between what exists and what users know exists.

## What Changes

- **Docs app (Starlight sidecar).** A new private workspace package `packages/docs-site/` (Astro + `@astrojs/starlight`, `base: "/docs"`) builds a static guide. The deploy workflow composes its output into `site/dist/docs/`, the same way `packages/shell` lands in `site/dist/app/`. The framework-free landing page (`site/index.html`, `site/build.mjs`) stays untouched, and `cd site && npm run build` stays independent of every workspace. Starlight provides the sidebar, TOC, prev/next, and Pagefind search (static, build-time index).
- **Shared look.** One `docs-theme.css` maps the site's token set (`--bg-primary`, `--accent`, … — the values lifted from `packages/client/src/index.css`) onto Starlight's `--sl-*` tokens for light and dark. A theme-sync head script keeps the docs theme in step with the site's `pi-theme` choice (`system | light | dark`). Both surfaces share the origin, so they share `localStorage`.
- **Feature registry = single source of truth.** `packages/docs-site/src/docs-registry.ts` is a hierarchical, declarative tree: 8 categories → main features → sub-features → typed capture targets (`view | component | dialog`). Each target is tagged with its source OpenSpec capability and a route or `data-testid`. The registry drives BOTH the sidebar and pages AND the screenshot capture set. It replaces `site/design-scratch/shots/scenarios.ts`, which is retired.
- **Reproducible screenshot pipeline.** The capture driver moves from `site/design-scratch/shots/` into `packages/docs-site/capture/`. It reads the registry, crosses each target with `[dark, light] × [desktop, mobile]`, and writes view shots plus element cutouts. Dialog targets are driven open by declarative `openVia` steps. Determinism comes from committed **synthetic** session fixtures (not the real-log transplant `corpus.mjs`), a frozen clock (`page.clock`), reduced motion, and disabled animations. The goal is "deterministic-enough", not byte-identical.
- **Storage + safety.** Screenshot PNGs are tracked with Git LFS (the repo's first `.gitattributes`), so regeneration does not bloat history. Every docs page carries a build-checked, hash-based CSP meta, because `/docs/` shares the `pi-dashboard.dev` origin and storage with the `/app/` shell. `.dockerignore` excludes the screenshots and fixtures from the harness image.
- **Theme-aware images.** A `<ThemedShot>` component renders the light and dark variants and reveals the one matching the active docs theme with CSS only (no flicker).
- **A few `data-testid` additions** where a registry target has no stable hook (surgical, no behavior change).
- **Deploy wiring.** `deploy-site.yml` builds `packages/docs-site` and copies it to `site/dist/docs/`. `packages/docs-site/**` joins the push path filter and `SITE_PATHSPEC` in `scripts/site-drift-decision.mjs`.
- **Non-goals**:
  - Do NOT re-introduce a framework into the landing page or into `site/build.mjs`.
  - Do NOT capture docs screenshots from the live dashboard or from real session logs.
  - Do NOT chase byte-identical pixels.
  - Do NOT document internal/engineering capabilities.
  - Do NOT add a JS-size gate (`marketing-site`: no budget without a checker).
  - Do NOT add a docs link to the landing page in this change.
  - Do NOT screenshot the Electron desktop app (not reachable from the docker browser); its page is text-only.

## Capabilities

### New Capabilities

- `end-user-documentation`: a categorized, searchable guide with screenshots, served at `/docs` by a Starlight sidecar app. It is skinned with the site's own tokens and driven by one hierarchical feature registry that is also the screenshot capture manifest. Screenshots come from synthetic fixtures, are reproducible and theme-aware, and include full views and element cutouts.

### Modified Capabilities

- `marketing-site`: the Pages artifact also carries the docs app at `/docs/`. The deploy push filter and the drift-check path set include `packages/docs-site/**`.

## Impact

- **New package**: `packages/docs-site/` — `astro.config.mjs`, `src/content/docs/**` (Markdown/MDX), `src/docs-registry.ts`, `src/styles/docs-theme.css`, `src/components/ThemedShot.astro`, `capture/` (driver + synthetic fixtures + seed), `public/screenshots/**` (committed).
- **Moved/retired**: `site/design-scratch/shots/{scenarios.ts,capture.spec.ts,corpus.mjs,seed.sh,...}` → replaced by `packages/docs-site/capture/`. `site/design-scratch/video/hero2/prep-assets.mjs` is re-pointed at the new output dir.
- **Modified**: `.github/workflows/deploy-site.yml` (LFS checkout, docs build/copy, size check), `scripts/site-drift-decision.mjs`, `.gitattributes` (new), `.dockerignore`, `packages/shared/src/__tests__/site-deploy-workflow-contract.test.ts`, a few client components (`data-testid`), directory `AGENTS.md` rows.
- **Deps**: `astro`, `@astrojs/starlight` (Pagefind bundled) in `packages/docs-site` only. No runtime/server deps; the root lockfile grows.
- **Build**: the docs build is static. Playwright runs only on `pnpm --filter ./packages/docs-site capture`, never at build time. The root `npm run screenshots` (site driver) is unchanged.
- **Contributors**: running capture needs `git-lfs`.

## Discipline Skills

- `security-hardening`: (1) the synthetic fixtures replace a script that copies real `~/.pi/agent/sessions` logs; verify that no real session content, path, or secret reaches committed PNGs or fixtures. (2) `/docs/` is same-origin with the `/app/` keyring; the hash-based CSP and the third-party-origin check are the mitigation.
- `performance-optimization`: screenshot payload (targets × 2 themes × 2 viewports). Per-image and total size budget, checked at capture and before deploy; LFS bounds history growth.
- `review-code`: a non-trivial multi-file change before commit.
