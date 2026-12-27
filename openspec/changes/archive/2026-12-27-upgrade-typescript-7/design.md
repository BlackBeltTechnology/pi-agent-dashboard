## Context

### What runs on TypeScript 7 today (7.0.2)

All of these go through `scripts/tsc7.mjs`, which resolves the `typescript-7`
alias (`package.json:174`) by path:

| Caller | Where |
|---|---|
| `lint`, `lint:e2e`, `quality:changed` | root `package.json` (CI: `ci.yml:236` onwards) |
| context-manager check | `scripts/tsc7-context-manager.mjs` |
| 7 package builds: `app-kit`, `bus-client`, `context-budget`, `kb`, `openspec-pipeline`, `tix`, `tix-api` | each `package.json` `build` |
| `team-app` `typecheck` | `packages/team-app/package.json` |
| kb development rebuild | `packages/kb/bin/kb.mjs:39` |
| reload, build and restart shell scripts | `scripts/{reload-all,build,rebuild-restart}.sh` |
| tests that compile | `send-types.test.ts`, `loader-neutral-source.test.mjs`, `openspec-pipeline/scripts/vitest-global-setup.mjs`, `tix/test-support/build.ts` |

### What still uses `typescript` 5.9.3

18 files load its JavaScript API and three tests run its compiler. This change
does not touch them. `migrate-ts-api-consumers`, the next change, lists and
rewrites them. **Until it lands, `typescript` 5.9.3 stays installed next to the
alias.**

### Measurements (2026-12-27, Apple silicon, spike in `/tmp`)

Diagnostics, 7.0.2 against 7.1.2:

| Project | 7.0.2 | 7.1.2 |
|---|---|---|
| root | 0 errors | 0 errors |
| `tests/tsconfig.json` | 0 | 0 |
| `packages/team-app` | 8 | the same 8 |
| context-manager check config | 2, in `kb-extension`, filtered by design | the same 2 |
| `bus-client/tsconfig.fixtures.json` | 0 | 0 |

- Root check, three alternating runs: 9.9, 7.6, 8.6 s on 7.0.2 and 4.3, 4.8,
  3.3 s on 7.1.2. The machine was busy, so read this as "about twice as fast".
- Emit of the 7 built packages is byte-identical between 7.0.2 and 7.1.2.
  Against 5.9.3 one file differs: `tix-api` `format/themes.d.ts` spells the same
  type in another way. `tix-api` was added after the switch to 7 and was never
  built with 5.9.
- `erasableSyntaxOnly` still reports TS1294.
- `pnpm install --lockfile-only` on a copy of the committed manifests and
  lockfile leaves one 7.x copy. The diff holds only TypeScript entries and the
  peer suffix of `i18next` and `@astrojs/starlight`. No refresh is needed first.

### What changes between 7.0.2 and 7.1.2

- `CHANGES.md` in the TypeScript repo gains one entry: conflicting declarations
  now report in every file involved, even with `skipLibCheck`. The repo has no
  such conflict (0 errors).
- The JavaScript API moves from `typescript/unstable/*` to stable paths such as
  `typescript/sync` and `typescript/ast`. `migrate-ts-api-consumers` uses it.
- `tsc` exits 2, not 1, when it reports errors. Every caller tests for
  non-zero only.
- The macOS arm64 binary needs macOS 13 (was 12). Binaries exist for macOS arm64/x64,
  Linux x64/arm64 and Windows x64. The licence is Apache-2.0. There is no
  install script, so `allowBuilds` does not change.
- pnpm's lockfile-only install accepted 7.1.2 without a
  `minimumReleaseAgeExclude` entry.
- `unverified`: the 7.1 announcement post. The GitHub release only links to it,
  so this list rests on `CHANGES.md`, the npm package and the measurements.

## Goals / Non-Goals

**Goals:**
- Run the current TypeScript 7 release.
- Type-check gates that cannot pass without checking.
- A `quality:changed` that gets past its type-check legs. (It still stops at
  `z-layer-lint`, see Follow-up.)

**Non-Goals:**
- Removing `typescript` 5.9.3 or rewriting its API users (D2).
- Any `tsconfig` change.
- The raw z-index debt that `z-layer-lint` reports (see Follow-up).
- Fixing the two `kb-extension` diagnostics that the context-manager check
  filters out.

## Decisions

### D1: Bump the alias, keep the exact pin

Change one specifier: `"typescript-7": "npm:typescript@7.1.2"`. The pin stays
exact, because a compiler patch can change diagnostics.

*Rejected here:* installing 7.x under the name `typescript`. Its main export
only has `version` and `versionMajorMinor`, so all 18 API users would break at
once. `migrate-ts-api-consumers` does it after the rewrite.

### D2: `typescript` 5.9.3 stays until `migrate-ts-api-consumers` (owner decision 2026-12-27)

The owner wants one TypeScript version, and wants the rewrite of the 18 API
users as its own change right after this one, so that the security bump does not
wait for it. Here the root `typescript` range and the lockfile entry 5.9.3 do
not change, and the test that `typescript` stays 5.x (`tsc7-wrapper.test.mjs`
E6) stays as it is.

*Rejected: do the rewrite here.* `bump-runtime-security-advisories` and the
eight upgrades behind it would wait for work that none of them needs.

### D3: The context-manager check fails closed

The script keeps only diagnostics located in `packages/context-manager/` and
ignores the compiler's exit status. With the alias missing or the compiler
crashing there are no such lines, so it prints `ok`. Both cases were reproduced.

The exit status cannot tell a crash from ordinary errors: on 7.1.2 both a Go
panic and reported diagnostics exit 2, and `scripts/tsc7.mjs` turns a killed
compiler into a silent exit 1. But diagnostics, also those without a location,
go to stdout, and everything abnormal goes to stderr. So `tsc7.mjs` gets one
line that reports `r.signal` on stderr, and the check reads stderr.

New rule. The check passes only when all of these hold:
- the compiler and its wrapper wrote nothing to stderr;
- no diagnostic is located in `packages/context-manager/`;
- no diagnostic lacks a file location (for example a bad config path);
- the compiler exited 0, or it reported at least one diagnostic located in
  another package.

On failure it prints the compiler's output. A spike of this rule passes on
7.0.2 and 7.1.2. It fails for a missing alias, a missing config, and a panic or
SIGKILL after a located `packages/kb-extension/` diagnostic.

A stray warning on stderr also fails the check. That is the safe direction, and
the output names the cause.

*Rejected:* requiring exit 0. The two known `kb-extension` diagnostics make the
compiler exit non-zero on every run.

### D4: Fix team-app and check it in `lint` (owner decision 2026-12-27)

| Error | Fix |
|---|---|
| `PersonaEditor.tsx:200` passes the toggled ids, which shadow the project list | Rename the toggled list to `next` at its declaration and its uses in lines 195, 199 and 202. `targetName` then reads the outer project list, and the notice shows names. |
| `SkillsPanel.tsx:38` passes `{id, name}` rows | `targetName` accepts `Pick<ProjectInfo, "id" \| "name">[]`, all it reads |
| `SkillForm.tsx:244,254,254,348,349` `entry` may be null | After the early returns, set `const existing = isNew ? null : entry` and narrow on `existing`. Narrowing on `entry` alone could show the edit view for a new skill while an old entry is still in state. |
| `chat-mock.ts:46` `shiftKey` missing | Add `shiftKey: boolean` to the mock's event type |

No `any`, no non-null `!`, no `@ts-expect-error`. Tried on a copy: 0 errors, and
all 93 team-app tests pass. Then add
`node scripts/tsc7.mjs --noEmit -p packages/team-app` to `lint`. `ci.yml` and
`publish.yml` run `lint`, so the leg cannot rot again. It costs about half a
second and needs no build output, because the package reads its siblings' sources.

*Rejected:* dropping the team-app leg from `quality:changed`. That hides a real
bug.
*Rejected:* a separate change. This change needs `quality:changed` as its own
verification, and the fix is four small edits.

### D5: Ship before `bump-runtime-security-advisories`

Task 6.0 there requires the team-app check to pass. It fails until D4 lands, so
that change cannot ship first. This change needs nothing from it: every
measurement above was made on the committed lockfile. The later refresh keeps
the exact alias pin.

*Rejected:* a third change with only the team-app fix. It adds a landing step
and solves nothing that this order does not.

## Seams under test

| Seam | Kind | Existing exemplar |
|---|---|---|
| `scripts/tsc7.mjs` → alias binary | process start | `scripts/__tests__/tsc7-wrapper.test.mjs` E1–E4 |
| `tsc7-context-manager.mjs` → `tsc7.mjs` output and exit status | process start, text parsing | same file, E4: copy the script into `<temp>/scripts/` next to a stand-in `tsc7.mjs`. It finds its root from its own path, so no new option is needed |
| Package emit, 5.9 against the wrapper | file output | same file, E8 |
| The root `lint` command string, run in a temp tree with the real wrapper, a link to `node_modules` and one-file projects | process start | same file, E3 (temp projects) |
| team-app leg of the root `lint` and `quality:changed` scripts | process start | same file, X4 (replaced: it allows 8 errors and also passes when the compiler crashes) |
| Persona notice text | component | `packages/team-app/src/__tests__/persona-editor.test.tsx` |

## Risks / Trade-offs

- [7.1.2 reports something new on Linux or on code merged meanwhile] → CI runs
  every leg on Linux before merge; the bump is its own commit.
- [A developer still on macOS 12 cannot type-check] → documented; the rollback
  below restores 7.0.2.
- [Another change edits `pnpm-lock.yaml` first] → rebase, then run
  `pnpm install` again instead of merging the file by hand.
- [Two TypeScript versions stay for a while] → accepted by the owner.
  `migrate-ts-api-consumers` follows directly and removes 5.9.3.

## Migration, compatibility and rollback

- **Migration:** gate fixes first, then team-app, then the bump. The gates are
  then trustworthy when the compiler changes. Developers run `pnpm install`.
- **Compatibility:** published packages, emitted files, the server and the
  Electron app are unaffected. Compiler flags stay the same.
- **Rollback:** each group is one commit and reverts alone. For the bump,
  revert the specifier and the lockfile, then run `pnpm install`. Pointing
  `pkgName` in `scripts/tsc7.mjs` at `typescript` still falls back to 5.9.

## Spec check

`spec-collateral.mjs` lists only shared-identifier matches, no conflicts. Knip
stays out of `quality:changed`, the `tsconfig` base rule and the host API
snapshot are untouched.

The requirement "TypeScript 7 compiles, TypeScript 5.x serves the JS API" holds
as written: 5.9.3 stays (D2). `migrate-ts-api-consumers` replaces it. Its clause
about unchanged emitted files is about the switch from 5.x to 7 (#874,
2026-10-12), and its scenario names four packages. `tix-api` came later
(2026-12-23), so it never switched and its different spelling in `themes.d.ts` is
not a violation. This change moves 7.0.2 to 7.1.2, where all seven packages are
byte-identical (task 3.2 repeats that comparison).

## Follow-up

`quality:changed` now runs past the team-app leg and stops at
`scripts/z-layer-lint.mjs`: 22 raw z-index entries in client components that
earlier changes merged while the team-app errors hid this step. CI does not run
it. Owner decision 2026-12-27: not fixed here, because it changes stacking order
in about 20 components, and the baseline is not re-frozen, because it may only
shrink. It needs its own change; until then `quality:changed` exits 1.

## Open Questions

None.
