## Why

`typescript` is pinned `^5.9` while 7.x (the native Go compiler, `tsgo`) is current. TS 7 changes compiler-API availability, some `tsconfig` defaults and emit details. Tooling that imports the TypeScript API (knip, codegraph, typed lint rules, `tsx` type-only paths) may need adaptation.

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Inventory every consumer of the `typescript` package API (not just `tsc`): `scripts/`, `packages/codegraph-*`, knip config, any `ts.createProgram` use.
- Decide: adopt TS 7 for type-checking only (keep a 5.x API copy for API consumers) or migrate fully.
- Re-baseline `tsconfig.base.json` and each package `tsconfig.json` against 7.x defaults; keep `erasableSyntaxOnly` and `NodeNext`.

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: root, `packages/{app-kit,bus-client,mcp-server-plugin,team-app,team-plugin,welcome}` (direct); every package type-checks with it, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `doubt-driven-review`: a compiler swap is hard to reverse across ~80 packages.
- `review-code`: before commit.
