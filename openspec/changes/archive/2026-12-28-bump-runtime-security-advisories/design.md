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
    (`proxy-addr`, `body-parser`). genai declares the SDK as an optional peer
    and imports only its types.
  - `@fission-ai/openspec` (`cross-spawn` 7.0.6)
  - `glob` > `minimatch` (`brace-expansion` 1.1.18)
- **Choice:** one `pnpm-workspace.yaml` `overrides` entry per vulnerable
  transitive copy whose fix is inside its parent's range, plus the one exception
  below. The final list comes from the audit after D1, not from this seed. The
  key is bounded on both sides inside one major, so other majors are never
  rewritten. Seed from the scratch run:
  - `"@modelcontextprotocol/sdk@>=1 <1.32.0"` (removes the SDK, `express`,
    `proxy-addr` and `body-parser` from the lockfile)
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
    pnpm does not re-resolve transitive copies.
- **Exception, `cross-spawn` 7:** `@fission-ai/openspec@1.14.3` pins exactly
  7.0.6, so the fix (7.1.1) is outside its range. The override goes there anyway,
  because 7.1 is a minor of the same major. Task 2.1 runs the OpenSpec CLI against
  it. It works for pnpm only; npm installs keep 7.0.6 (D7). Removal condition:
  `upgrade-openspec-cli-2`. Any other fix outside a parent's range goes to an
  owner change, not to an override.
- **Rejected:**
  - Unbounded overrides (`proxy-addr: 2.0.8`): they would also pin future
    majors.
  - Waiting for a pi release: pi is the upstream we pin, and a release would
    not come on our schedule.
- **Constraint:** overrides live only in `pnpm-workspace.yaml`. When that
  file exists, package.json `pnpm.*` is ignored.

### D3 — Explicit pins: edit the manifest, keep exact pins exact

Playwright stays exact per `playwright-e2e-qa`. `mailparser` stays exact
(3.15.14, owner decision 2026-12-27). From 3.15.11 it bundles its HTML packages
with the fixed `domutils`. No pnpm override is needed, and npm installs get the
fix too. `pnpm audit` cannot see an advisory in the bundled code, so keep the pin
current.

**Biome stays at 2.5.11** (outcome of task 3.6). With 2.6.12, `biome lint .`
reports 52 new error-tier findings: 46 `nursery/noMisusedPromises` and 6
`nursery/noFloatingPromises` in about 50 files this change does not touch. The
`code-quality-loop` spec requires both rules at error severity, so they cannot be
relaxed. Biome has no advisory. Fixing them belongs in a change of its own.

**knip is pinned to exact 6.33.0.** The refresh moved it to 6.58.0, which reports 26
more unused exports and types (15 + 11) in files this change does not touch;
`knip-ratchet` has a baseline of 0. Same reasoning as Biome: a dev tool without an
advisory, cleanup in a change of its own. This is the one added specifier edit.

**React moves to 19.3.1 with the refresh** (owner decision 2026-12-28). `react-dom`
19.3 adds about 29 KB to each welcome page, over the regression ceilings in
`packages/welcome/scripts/bundle-budget.mjs`. The owner approved new ceilings, 4%
above the new measurement. The host shims export React's new names
(`ViewTransition`, `addTransitionType`, `browser` of react-dom).

**One Starlight inline-script hash changed** (owner decision 2026-12-28). Starlight
0.43.4 changed the text of its theme-select script. The new hash replaces the old
one in the docs-site CSP allowlist.

**Final override list** (the audit after D1 decides, not the D2 seed): the refresh
already moved `cross-spawn` 6 to 6.0.10, `hast-util-raw` to 9.2.2 and
`hast-util-from-html` to 2.1.0, so they need no override. The audit added
`fast-uri` 3.1.6 and `tar` 7.5.22, both under `app-builder-lib`.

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
- npm-channel rows (D7) sit under the heading "npm channel (undiffed, like
  URL-tarball rows)". The checker (`check-advisory-triage.mjs:86`) treats a
  section as undiffed only when its heading contains "URL-tarball"; it then
  checks the link but not the owner. Task 5.2 checks the owner. No checker
  change is needed.

### D7 — The npm channel is triaged by reasoning, audited after release

- `generate-runtime-lock.mjs` resolves the sibling packages from the
  registry at the release version, so it cannot audit this change before
  publish.
- npm channels resolve fresh, so in-range fixes land without overrides;
  exact-pinned transitives do not. Those are listed now: `cross-spawn`
  7.0.6 via `@fission-ai/openspec@1.14.3` → `upgrade-openspec-cli-2`.
- After the next release, the published `runtime-lock.json` is copied to an empty
  directory as `package-lock.json` and `npm audit --package-lock-only` runs there
  (manual post-merge task). Under its own name npm fails with `ENOLOCK`; renamed,
  the audit of 0.13.0 worked without a `package.json` (1178 packages).
- Released desktop apps install from the same lock (`release_lock` in
  `_electron-build.yml`), so that audit covers them. The floating install is used
  only by on-demand and e2e builds. It is never released and stays unaudited.

### D8 (durable) — Playwright resolution follows the root pin

- `pnpm-workspace.yaml` overrides `playwright` and `playwright-core` to the
  root `@playwright/test` version.
- A unit test fails when the override and the root pin differ.
- Without it, every lockfile refresh can move the caret consumers'
  `playwright` and hoist a second browser revision.

### D9 — Mockup-loop `vite` peer: only fixed versions

- **Choice:** `>=6.4.6 <7.0.0 || >=7.3.8 <8.0.0 || >=8.1.7 <8.2.0 || >=8.2.5 <8.3.0 || >=8.3.7`.
  It leaves out every range listed in GHSA-p4f5-76q4-ffq7. All of 5.x is affected.
- **Rejected:**
  - An open `>=7.3.8`: it admits affected Vite 8 releases.
  - A bound at `<8`: today's range already allows Vite 8, so projects on a fixed
    Vite 8 would get a peer conflict on install.
- `upgrade-build-toolchain` narrows this to 8.4 and later for its own reasons.

## Risks / Trade-offs

- [Fastify 5.12.1 → 5.12.10 changes hook or route edge cases] → full vitest
  run plus docker E2E smoke, focused on the auth guard, CORS and rate-limit
  suites.
- [`@modelcontextprotocol/sdk` leaves the lockfile] → genai imports only its
  types. Run the bridge and model-proxy suites.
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
- A child process that parses one `.eml` through `lib/eml.ts`, killed from outside
  after 30 seconds: catches a parser that blocks the event loop, which a timer in
  the same process cannot. Measured with a 600 KB `To:` header: under 0.1 s on
  mailparser 3.15.14. On 3.9.14, 390 KB takes 57 s and the time grows with the
  square of the size.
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
