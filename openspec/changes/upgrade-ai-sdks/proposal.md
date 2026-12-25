## Why

Two AI SDKs are majors behind: `@google/genai` 1.52 → 3.12 (`packages/video-production`) and `@agentclientprotocol/sdk` 1.8 → 2.16 (`packages/server`, ACP bridge). Old `@google/genai` also pulls an older `@modelcontextprotocol/sdk`, which `bump-runtime-security-advisories` covers only through an override.

This is a scoped stub from the 2026-12-24 dependency audit. Plan it with `plan-proposal` before implementation. The plan must read every listed package's major release notes, add spec deltas where a specified behaviour moves, and resolve the `Docs:` line.

## What Changes

- Bump `@google/genai` to 3.x in `video-production` and adapt the client API calls.
- Bump `@agentclientprotocol/sdk` to 2.x in `server` and adapt the ACP protocol types/handshake; keep wire compatibility with ACP agents in use.
- Re-check whether the `@modelcontextprotocol/sdk` override from `bump-runtime-security-advisories` can be dropped (only if pi-ai's own copy is fixed).

## Capabilities

### New Capabilities

TBD during planning.

### Modified Capabilities

TBD during planning (likely none beyond version-specific requirements; set `skip_specs: true` if none).

## Impact

- Packages: `packages/video-production`, `packages/server`, `pnpm-lock.yaml`.
- Related: `bump-runtime-security-advisories` (lockfile refresh, overrides).
- Docs: TBD during planning.
- Mockup: TBD during planning.

## Discipline Skills

- `doubt-driven-review`: ACP is a public protocol surface toward external agents.
- `review-code`: before commit.
