## Context

See proposal.md - Why. Measured facts this design relies on come from a
scratch worktree at `develop` HEAD (2026-12-24), pnpm 11.15.1:

| step (`pnpm audit --prod`) | critical / high / moderate |
|---|---|
| committed lockfile | 7 / 62 / 93 |
| after in-range refresh (D1) | 3 / 20 / 52 |
| after refresh + D2 overrides + `mailparser` 3.15.9 | 1 / 6 / 18 |

- `pnpm update -r --lockfile-only` without `--no-save` rewrote 74
  `package.json` files. It turned `^0.12.1` workspace ranges into
  `workspace:^` and `^1.11.0` pi ranges into exact `1.11.0`.
  `node scripts/verify-release-deps.mjs` then failed 23 rules.
- `--no-save` leaves every manifest untouched and the checker passes
  (`13 rules passed`).
- `pnpm update --depth Infinity` re-resolves no transitive copy: `proxy-addr`
  stays at 2.0.7 although 2.0.8 is in range. That is why D2 uses overrides.
- The pi resolutions are governed pins. `pnpm-workspace.yaml` `overrides`
  holds them, and `scripts/verify-release-deps.mjs` checks them for
  coherence.
- `minimumReleaseAgeExclude` (`pnpm-workspace.yaml:126`) shows the repo runs
  with a release-age floor. Very fresh releases can be refused by resolution.
- The advisory checker hard-codes its default inputs to the archived B26r
  change (`scripts/check-advisory-triage.mjs:36-38`) and accepts
  `--snapshot/--triage` overrides (`:6`).
- `ansi-to-react` has no importer in `packages/`. Two places still name it:
  `packages/client/vite.config.ts:166` (`manualChunks.util`) and a historical
  comment in `packages/client/src/components/tool-renderers/BashToolRenderer.tsx:9`.
- `packages/browser-plugin/src/server/dedicated/dedicated-deny.ts:30`
  documents its classified-command inventory as "playwright-core 1.62.1's
  protocol".

## Goals / Non-Goals

**Goals**
- No `reachable` critical or high advisory remains without an owner change.
- No manifest specifier changes except the listed explicit pins.

**Non-Goals**
- Semver-major bumps, including 0.x minors.
- Removing the build-only electron icon tree (`electron-icon-builder` →
  phantomjs). That belongs to `upgrade-electron-45`.
- Adding an audit gate to CI. Advisories are published continuously, so a
  CI gate would turn red without any code change.

## Decisions

### D1 (durable) — Refresh with `pnpm update -r --no-save --lockfile-only`, never a bare `pnpm update`

- **Context:** a bare `pnpm update -r` rewrites specifiers. It breaks
  `scripts/verify-release-deps.mjs` (`checkPiRangeShapes`, governed pi pins)
  and `scripts/verify-lockfile-versions.mjs` (the "Release lockfile MUST
  mirror workspace versions" gate rejects `workspace:^` cross-refs).
- **Choice:** refresh resolutions only. Explicit bumps (D3) edit the
  manifest by hand, then run `pnpm install --lockfile-only`.
- **Rejected:**
  - Bare `pnpm update -r` plus reverting the manifests: the lockfile would
    keep the `workspace:^` specifiers, which then drift from the manifests.
  - `pnpm update <pkg>` per package: 74 commands for the same result.
- The procedure is durable: a task promotes it to `docs/` via DocScribe.

### D2 (durable) — Selector-bounded overrides for transitive advisories

- **Context:** the vulnerable copies sit under dependencies we do not control:
  - pi-ai > `@google/genai` > `@modelcontextprotocol/sdk` > express
    (`proxy-addr`, `body-parser`)
  - `@fission-ai/openspec` (`cross-spawn` 7.0.6)
  - `glob` > `minimatch` (`brace-expansion` 1.1.18)
- **Choice:** one `pnpm-workspace.yaml` `overrides` entry per vulnerable
  transitive copy whose fix is inside its parent's range. The final list
  comes from the audit after D1, not from this seed. The key is bounded on
  both sides inside one major, so other majors are never rewritten. Seed
  from the scratch run:
  - `"proxy-addr@>=2 <2.0.8"`
  - `"body-parser@>=2 <2.4.0"`
  - `"@modelcontextprotocol/sdk@>=1 <1.32.0"`
  - `"brace-expansion@>=1 <1.1.21"` and `"brace-expansion@>=2 <2.1.7"`
    (targets = newest patch of each line past the moderate fix too)
  - `"cross-spawn@>=6 <6.0.10"` (`appdmg` > `execa ^6`) and
    `"cross-spawn@>=7 <7.1.1"`
  - `"hast-util-raw@>=9 <9.2.2"` and `"hast-util-from-html@>=2 <2.1.0"`
    (each pulls `parse5` ^8, fixing GHSA-wp8c-jm64-5g84)
  - Each entry carries a comment with the GHSA ids and its removal
    condition. Most of these copies are already in range of their parents,
    so the condition is "drop when a lockfile regenerated without the
    override still resolves ≥ the fixed version". The real cause is that
    pnpm does not re-resolve transitive copies. `cross-spawn`'s condition is
    `upgrade-openspec-cli-2` (exact pin in `@fission-ai/openspec@1.14.3`).
- **Rejected:**
  - Unbounded overrides (`proxy-addr: 2.0.8`): they would also pin future
    majors.
  - Waiting for a pi release: pi is the upstream we pin, and a release would
    not come on our schedule.
- **Constraint:** overrides live only in `pnpm-workspace.yaml`. When that
  file exists, package.json `pnpm.*` is ignored.

### D3 — Explicit pins: edit the manifest, keep exact pins exact

Playwright stays exact per `playwright-e2e-qa`. `mailparser` stays exact
(3.15.9).

### D4 — Remove `ansi-to-react`

Drop the dependency and its `manualChunks` entry. Rewording the historical
comment is not needed: it describes the previous implementation.

### D5 — Re-audit `dedicated-deny.ts` against playwright-core 1.66.1

Diff the classified domains against 1.66.1's protocol. Add any new
command to its class, and update the version in the comment.

### D6 — Triage lives in this change; the archived B26r triage is history

- Commit `advisory-audit-snapshot.json` (final full `pnpm audit --json`) and
  `advisory-triage.md` in this change dir.
- Check them with `node scripts/check-advisory-triage.mjs --snapshot <dir>/…
  --triage <dir>/…`.
- The checker defaults and `advisory-triage-check.test.ts` (WE39 asserts the
  B26r carve-out rows) keep pointing at the archived B26r files.
- **Trade-off:** no gate re-checks this triage after merge. Advisories are
  published continuously, so a committed snapshot goes stale anyway; the
  next refresh change re-triages.
- A GHSA shared by several copies gets one row (the checker rule). Its
  class follows the most exposed copy and the reason lists every path.
- npm-channel rows (D7) sit in an undiffed section, like the URL-tarball
  rows. The checker requires their link and owner but does not diff them.

### D7 — The npm channel is triaged by reasoning, audited after release

- `generate-runtime-lock.mjs` resolves the sibling packages from the
  registry at the release version, so it cannot audit this change before
  publish.
- npm channels resolve fresh, so in-range fixes land without overrides;
  exact-pinned transitives do not. Those are listed now: `cross-spawn`
  7.0.6 via `@fission-ai/openspec@1.14.3` → `upgrade-openspec-cli-2`.
- After the next release, `npm audit --package-lock-only` runs against the
  published `runtime-lock.json` (manual post-merge task).

### D8 (durable) — Playwright resolution follows the root pin

- `pnpm-workspace.yaml` overrides `playwright` and `playwright-core` to the
  root `@playwright/test` version.
- A unit test fails when the override and the root pin differ.
- Without it, every lockfile refresh can move the caret consumers'
  `playwright` and hoist a second browser revision.

## Risks / Trade-offs

- [Fastify 5.12.1 → 5.12.10 changes hook or route edge cases] → full vitest
  run plus docker E2E smoke, focused on the auth guard, CORS and rate-limit
  suites.
- [`@modelcontextprotocol/sdk` 1.30 → 1.32 under pi-ai] → minor bump of a
  surface the dashboard does not exercise (accepted in B26r). Run the bridge
  and model-proxy suites.
- [Biome 2.6 adds rules] → run whole-repo `pnpm exec biome lint .` (the CI
  Tier A gate, `ci.yml:247`), not `quality:changed`. Fix or ratchet new
  error-tier findings in this change, or keep biome at 2.5.11 and record
  why.
- [Playwright 1.66 needs a new Chromium revision] → `npx playwright install
  chromium` on dev hosts. CI and docker images pick it up from the pin.
- [`minimumReleaseAge` refuses a just-published target] → use the newest
  version past the floor, record it in the task note, and re-check the
  audit. Never add a blanket age exclusion.
- [The hoisted layout leaves stale nested orphans after lockfile changes] →
  every manifest step ends with a full `pnpm install` (not
  `--lockfile-only`), and `openspec --version` runs after the last one.
- [Override drift: an override outlives its reason] → each entry has a
  removal condition in its comment. The triage table lists the same GHSA.

## Migration Plan

Single PR. Rollback = revert the commit: lockfile, overrides and pins move
as one unit. Developers run `pnpm install` after pulling. Per the
hoisted-layout lesson, they check for stale nested orphans
(`openspec --version`).

## Seams under test

- `scripts/verify-release-deps.mjs`: catches specifier rewrites, pi-pin and
  workspace-range drift. Misses runtime behaviour.
- `scripts/check-advisory-triage.mjs --snapshot --triage` on this change's
  files: catches an untriaged or ownerless GHSA of any severity. Misses
  advisories published after the snapshot.
- Playwright coherence test (new, `packages/shared/src/__tests__/`): catches
  an override that differs from the root pin.
- `scripts/verify-lockfile-versions.mjs`: catches workspace cross-ref drift
  in the lockfile.
- The CI build-warning gate (`ci.yml:253-266` grep set): catches regressed
  build warnings after the vite bump and the `manualChunks` edit.
- Existing server vitest suites (auth guard, CORS, rate-limit, `.eml`
  preview, model-proxy): catch behaviour regressions from the
  fastify / mailparser / MCP-sdk moves.
- `dedicated-deny` unit tests: catch an unclassified protocol command after
  the Playwright bump.
- Docker harness E2E smoke: catches packaging and runtime wiring breaks that
  unit suites cannot see.
