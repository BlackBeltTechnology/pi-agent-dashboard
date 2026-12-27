## Why

Two TypeScript versions are installed. The repo compiles with TypeScript 7
through the alias `typescript-7`, and `typescript` 5.9.3 stays only because 18
files load its JavaScript API: two code generators, five repo scripts and eleven
tests. TypeScript 7.1 has its own API, stable for the whole 7.x series, so 5.9
can go.

The owner decided on 2026-12-27 to rewrite these files, and to do it in its own
change right after `upgrade-typescript-7`, so that the security bump does not
wait for it. Users get nothing from the rewrite. It leaves one version to
maintain.

## What Changes

- Rewrite the 18 files that use the 5.9 JavaScript API for the 7.1 API. All 18
  can be rewritten; a spike did it and their tests pass.
- Move the two tests that run the 5.9 compiler to the 7.1 compiler.
- Declare one version: `typescript` becomes `7.1.2` (exact), the `typescript-7`
  alias and every 5.x range in the workspace manifests go away.
- Regenerate `packages/mcp-server-plugin/src/server/generated/tools.ts`. Two
  `enum` lists change their order, because version 7 sorts union members.

What stays: two nested copies of `typescript@6.0.3`. `pi-blackhole` 0.6.0, a dev
dependency of `packages/context-manager`, pins it exactly and also brings
`tsup`. No repo code loads either copy. Nothing forces a 5.x copy.

Not changed: the compiler version, `tsconfig.base.json` and every package
`tsconfig.json`.

`rewrite.patch` in this folder is the spike's diff, kept as a reference.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `code-quality-loop`: "TypeScript 7 compiles, TypeScript 5.x serves the JS API"
  is removed. "TypeScript 7 compiles and serves the compiler API" replaces it.

## Impact

- Files:
  - the 18 API users and the 2 compiler tests listed in design.md D6
  - `scripts/lib/parse-source.mjs` and `.d.mts` (new)
  - `scripts/tsc7.mjs`, `scripts/__tests__/tsc7-wrapper.test.mjs`,
    `scripts/__tests__/tsc7-context-manager.test.mjs`
  - root `package.json`, the manifests of `bus-client`, `mcp-server-plugin`,
    `app-kit`, `team-app`, `team-plugin` and `welcome`, `pnpm-lock.yaml`
  - `packages/mcp-server-plugin/src/server/generated/tools.ts` and
    `src/server/__tests__/tools.test.ts`
- One shipped file changes: two MCP tool schemas list the same `enum` values in
  another order. No TypeScript copy ships in a published package, the server
  bundle or the Electron app.
- Needs the 7.1.2 alias from `upgrade-typescript-7`, nothing else. No other
  change waits for it.
- Editors set to the workspace TypeScript lose the 5.9 language service and need
  TypeScript 7 support.
- Docs: none - developer tooling. Developer notes (`docs/code-quality.md`,
  `docs/faq.md`) are updated.
- Mockup: skipped - no visual change.

## Discipline Skills

- `stable-tests`: the tests start compiler and generator processes.
- `review-code`: before commit.
- No security, performance-budget or observability trigger: this is developer
  tooling.
