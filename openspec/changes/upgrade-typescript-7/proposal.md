## Why

The repo already compiles with TypeScript 7. `migrate-typecheck-to-ts7` (#874)
moved every type-check and every `tsc` build to `scripts/tsc7.mjs`, which runs
the npm alias `typescript-7` = `typescript@7.0.2`. `typescript@5.9.3` stays
installed only for its JavaScript API. So the compiler move to 7 is done. Three
things are left:

- **The pin is one minor behind.** `typescript@7.1.2` is `latest` (published
  2026-12-17). On this repo it reports the same diagnostics, emits the same
  files and checks the root program about twice as fast (median 8.6 s → 4.3 s).
- **One type-check gate can pass without checking.**
  `scripts/tsc7-context-manager.mjs` prints `ok` and exits 0 when the compiler
  is missing or crashes. That is the wrong gate to trust during a compiler bump.
- **`quality:changed` cannot pass.** Its `packages/team-app` leg has 8 type
  errors and exits 1, so the later legs (context-manager, `lint:e2e`, tests)
  never run. #874 recorded the errors as out of scope, and CI does not check
  team-app. One of the 8 errors is a real bug: a persona notice shows project
  ids instead of names.

## What Changes

- Bump the root alias `typescript-7` from `npm:typescript@7.0.2` to
  `npm:typescript@7.1.2` (exact pin).
- Make `scripts/tsc7-context-manager.mjs` fail when the compiler did not run,
  crashed, was killed, or reported an error without a file location.
  `scripts/tsc7.mjs` reports a killed compiler on stderr (one line).
- Fix the 8 `packages/team-app` type errors and add the team-app check to the
  root `lint` script, which CI runs (owner decision 2026-12-27).

What stays: `typescript` 5.9.3, for the 18 files that load its JavaScript API.
The owner wants one version in the end, and decided on 2026-12-27 that the
rewrite of these files is its own change right after this one:
`migrate-ts-api-consumers`. Until it lands, both versions are installed.

Not changed: `tsconfig.base.json` and every package `tsconfig.json`.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `code-quality-loop`: two added requirements. A filtered type-check fails
  closed, and `lint` covers the team app.

## Impact

- Files:
  - `package.json` (alias, `lint`), `pnpm-lock.yaml`
  - `scripts/tsc7-context-manager.mjs`, `scripts/tsc7.mjs`
  - `packages/team-app/src/persona/PersonaEditor.tsx`,
    `src/skills/SkillForm.tsx`, `src/shell/TargetSelector.tsx`,
    `src/__tests__/chat-mock.ts`
  - `scripts/__tests__/tsc7-wrapper.test.mjs` (the "≤ 8 errors" allowance, the
    `lint` failure case, one more package in the emit check)
  - `scripts/__tests__/tsc7-context-manager.test.mjs` (new)
  - `packages/team-app/src/__tests__/persona-editor.test.tsx`
- Developers on macOS need macOS 13 or later (7.0.2 needed 12).
- No runtime impact. No TypeScript copy ships in a published package, the server
  bundle or the Electron app. Emitted JavaScript and `.d.ts` files are
  byte-identical to 7.0.2.
- Ships before `bump-runtime-security-advisories`, and eight upgrades wait for
  that one. Task 6.0 there expects the team-app check to pass, which needs only
  task group 2 here. This change does not need the refreshed lockfile: on the
  current one, the bump changes only TypeScript entries.
- Docs: none - developer tooling. The one visible text fix restores the
  intended wording and no docs page describes it. Developer notes
  (`docs/code-quality.md`, `docs/code-quality.agent.md`, `docs/faq.md`,
  `docs/context-manager.md`) are updated.
- Mockup: skipped - no visual change. One notice shows project names instead of
  ids.

## Discipline Skills

- `stable-tests`: the wrapper tests start compiler processes.
- `review-code`: before commit.
- No security, performance-budget or observability trigger: this is developer
  tooling, and the speed-up is measured, not budgeted.
