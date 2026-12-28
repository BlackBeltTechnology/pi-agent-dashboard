## Why

The dependency audit of 2026-12-24 (after syncing `node_modules` to the
committed lockfile) reports **7 critical / 62 high / 93 moderate** advisories
with `pnpm audit --prod`, and 10 / 99 / 105 with the full `pnpm audit`. The 2026-10-23 triage
(`openspec/changes/archive/2026-10-23-harden-cors-and-csp-reporting/advisory-triage.md`)
already assigned the reachable runtime ones to this change. That backlog has
grown since then. Advisories the dashboard can reach at runtime include:

- `fastify` 5.12.1, the server's request pipeline (GHSA-p68q-wchp-6fh7 auth
  bypass and others). Fixed in ≥ 5.12.5; latest 5.12.10.
- `vite` 6.4.3, the client build and the `--dev` proxy (critical). Fixed in ≥ 6.4.6.
- `handlebars` via `asciidoctor` in the server (critical). Fixed in ≥ 4.7.10.
- `proxy-addr`, `body-parser` and `@modelcontextprotocol/sdk` via `pi-ai` >
  `@google/genai` (critical/high in the audit; genai imports only types from the
  SDK, so they are not reachable).
- `nodemailer` and `deepmerge-ts` via `mailparser`, which is exactly pinned at
  `3.9.14` (the `.eml` preview).
- `undici`, `ws`, `dompurify`, `mammoth`, `zod`, `cross-spawn` (via
  `@fission-ai/openspec`), `brace-expansion`, `fast-uri`, `node-forge` and
  `axios` (via `acme-client`).
- `linkify-it` via `ansi-to-react`. The client no longer imports
  `ansi-to-react`; only a Vite `manualChunks` entry still names it
  (`packages/client/vite.config.ts:166`).

There are also 74 outdated packages that only need a minor or patch update.
Most of them are inside their declared ranges, so refreshing the lockfile is
enough. The security fixes and the routine refresh touch the same lockfile, so
they ship together.

## What Changes

- Refresh every resolution to the newest version its declared range allows,
  without rewriting any `package.json` specifier (`pnpm update -r --no-save
  --lockfile-only`). A specifier rewrite breaks
  `scripts/verify-release-deps.mjs` and `scripts/verify-lockfile-versions.mjs`.
- Derive the override list from the audit taken after the refresh, not from
  a fixed list. A transitive critical/high copy whose fix lies inside the
  declared range of its parent chain gets a selector-bounded override in
  `pnpm-workspace.yaml`, on the package itself or on the nearest parent
  whose in-range release pulls the fix (pnpm does not re-resolve transitive
  copies). One exact pin gets an override too: `cross-spawn` 7.0.6 under
  `@fission-ai/openspec` (design D2). Found so far:
  - `@modelcontextprotocol/sdk` (pnpm then drops this optional peer together
    with `express`, `proxy-addr` and `body-parser`)
  - `brace-expansion` 1.x/2.x
  - `cross-spawn` 6.x (`appdmg` > `execa`, fix 6.0.10) and 7.x
  - `parse5` 7 → 8 through `hast-util-raw` ≥ 9.2.2 and
    `hast-util-from-html` ≥ 2.1.0 (in range of `rehype-raw`/`rehype-katex`)
- Tighten the published `frontend-mockup-loop` `vite` peer range
  (`packages/mockup-loop/package.json`) so it excludes the versions affected
  by the critical dev-server advisory GHSA-p4f5-76q4-ffq7 (fixed in 6.4.6,
  7.3.8, 8.1.7, 8.2.5 and 8.3.7). The mock site can serve over the LAN. Its own
  LAN version check follows in `upgrade-build-toolchain`.
- Pin every resolution of `playwright` and `playwright-core` to the root
  `@playwright/test` version (an override plus a coherence test). Caret
  consumers (`deck3d`, `welcome`) can then never move the browser revision
  silently (`playwright-e2e-qa`).
- Bump the exact pins whose fix or update is a minor or patch:
  - `electron` 44.9.0 → 44.9.1 (high GHSA-jr5w-w6x2-84p9; the literal pin is
    kept per `electron-build-pipeline`)
  - `mailparser` 3.9.14 → 3.15.14 (owner decision 2026-12-27; moves transitive
    `nodemailer` 9 → 11 on the `.eml` path. Since 3.15.11 it bundles its HTML
    packages with the fixed `domutils`, so `html-to-text` and `deepmerge-ts`
    leave the lockfile)
  - root and `docs-site` `@playwright/test` 1.62.1 → 1.66.1 (explicit, per
    `playwright-e2e-qa`)
  - `@biomejs/biome` stays at 2.5.11 and `knip` is pinned to 6.33.0: newer versions
    add findings in untouched files (outcome, design D3)
  - `@tanstack/react-virtual` 3.14.10 → 3.15.4
- Add `semver` to the `frontend-mockup-loop` devDependencies for its peer-range test.
- Not edited:
  - `@napi-rs/keyring`: `verify-release-deps.mjs` pins 2.1.2 literally.
  - Caret-ranged packages (`@types/mailparser`, `@git-diff-view/*`,
    `@astrojs/starlight`, `@mswjs/interceptors`, `fflate`): the refresh moves
    them.
- Remove the unused `ansi-to-react` dependency and its `manualChunks` entry.
  This retires `linkify-it` 3.x.
- Triage every GHSA of the final full `pnpm audit --json` in this change's
  dir (`advisory-audit-snapshot.json`, `advisory-triage.md`). Check it with
  `check-advisory-triage.mjs --snapshot … --triage …`. The archived B26r
  files and their WE39 test stay as they are (they assert history).
  - `reachable` rows name a successor change, never this one.
  - Known residue that needs a major:
    - `domutils` 3.x under `htmlparser2` 10 in the untrusted-content guard →
      `fix-guard-hidden-markup`, class `accepted`: no runtime code calls an
      affected function. If that change lands first, only the docs-site copy is
      left.
  - Build-only residue:
    - `vitest` 2, `tinypool` and `vite` 5.x in 8 packages, `parse5` 7 via
      `jsdom` 25 → `upgrade-build-toolchain`
    - `electron-icon-builder`, `appdmg` → `upgrade-electron-45`
    - `tar` 7 via Electron Forge and `electron-builder`: no fix within 7.x;
      `upgrade-openspec-cli-2` re-triages it when `tar` starts to ship to users
    - the docs-site astro tree (including its `domutils` 3.x copy)
  - A GHSA shared by several copies gets one row whose class follows the
    most exposed copy still in the snapshot, with every path named.
  - npm-channel residue that is absent from the pnpm snapshot (for example
    `cross-spawn` 7.0.6 via `@fission-ai/openspec@1.14.3`) goes in a
    separate section "npm channel (undiffed, like URL-tarball rows)" with its
    owner. The checker skips the snapshot comparison only for headings that
    contain "URL-tarball".
- npm delivery channel: `runtime-lock.json` and the Electron floating bundle
  are resolved by npm at release and ignore pnpm overrides. In-range fixes
  land there by fresh resolution; exact-pinned transitives do not.
  - Known case: `cross-spawn` 7.0.6 exact-pinned by
    `@fission-ai/openspec@1.14.3` → `upgrade-openspec-cli-2`, named in its
    triage row.
  - A post-release check audits the published `runtime-lock.json`. npm installs
    and released desktop apps use that lock. The floating Electron bundle is
    built only on demand and in e2e runs, never released; it is not audited.
- Out of scope, each with a named owner:
  - Semver-major bumps → the `upgrade-*` changes, except `htmlparser2` 12 →
    `fix-guard-hidden-markup` and `@google/genai` 3 → `migrate-pi-veo-model`.
  - 0.x minors that semver treats as breaking:
    - `three` → `upgrade-three`
    - `katex` and `monaco-editor` → `upgrade-mermaid-13`
    - `sharp` → `upgrade-electron-45`
    - `iconv-lite` → `upgrade-server-libs`
  - `pi-blackhole` → `adopt-pi-blackhole-0-6`
  - `@blackbelt-technology/pi-dashboard-subagents` → `refresh-docker-ci-pins`

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. Dependency-only change: no specified behaviour changes, so the change
sets `skip_specs: true`. The `playwright-e2e-qa` pin requirement is kept
(still an exact version) and names no version number.

## Impact

- Files:
  - `pnpm-lock.yaml`
  - `pnpm-workspace.yaml` (overrides)
  - `package.json`
  - `packages/server/package.json`
  - `packages/client/package.json` and `packages/client/vite.config.ts`
  - `packages/docs-site/package.json` (Playwright pin)
  - `packages/browser-plugin/src/server/dedicated/dedicated-deny.ts` (its
    protocol inventory names playwright-core 1.62.1)
  - `packages/extension/.pi/skills/browser/SKILL.md` (`npx playwright@1.62.1
    install chromium`)
  - `packages/electron/package.json` (electron 44.9.1)
  - the triage files in this change dir
  - `docs/playwright.config.ts.AGENTS.md` and
    `docs/pnpm-workspace.yaml.AGENTS.md` (via DocScribe)
- Compatibility:
  - Direct dependencies move within their majors.
  - The `mailparser` bump moves its transitive `nodemailer` across majors
    (9 → 11) and replaces its HTML packages with a bundled copy on the `.eml`
    preview path; the `.eml` preview suites gate it.
  - The `@modelcontextprotocol/sdk` override removes an unused optional peer of
    `@google/genai` from the lockfile. Fastify patch
  releases have changed hook and route-matching edge cases before. Biome
  2.6 added lint findings, so it is not bumped here (design D3).
- Verification:
  - full vitest suite
  - the CI build-warning gate
  - whole-repo `biome lint .`
  - `verify-release-deps.mjs` and `verify-lockfile-versions.mjs`
  - the guard, CORS and rate-limit, bridge and model-proxy, and `.eml`
    suites
  - the docker harness E2E smoke
  - the advisory checker
  - the post-release npm runtime-lock audit
- Rollback: revert the commit. The lockfile, overrides and pins move
  together.
- Global environment note (not a repo change): the developer machine's global
  `pi` is 1.10.0, below the repo floor of 1.11.0.
- Docs: none - dependency versions only, no user-visible behaviour changes
  (developer notes on the refresh procedure go under `docs/` via DocScribe;
  they are not end-user docs-site pages).
- Mockup: skipped — the client edits remove an unused dependency and a
  chunk-split entry; nothing a user sees changes.

## Discipline Skills

- `security-hardening`: the purpose of the change is closing advisories the
  dashboard can reach, including an auth bypass in its request pipeline.
- `doubt-driven-review`: overrides under pi-ai and the fastify request
  pipeline are trust-bearing. Confirm guard, CORS and rate-limit behaviour
  are unchanged before it lands.
- `review-code`: before commit.
