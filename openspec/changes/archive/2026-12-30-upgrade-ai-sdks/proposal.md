## Why

The dependency audit of 2026-12-24 listed two AI SDKs as majors behind. A check
of the code and the release notes shows that neither should simply be bumped:

- `@agentclientprotocol/sdk` (`~1.8.0` in `packages/server/package.json:80`,
  latest 2.16.1) has **no importer**, not even a type import. The ACP bridge
  speaks JSON-RPC through its own peer
  (`packages/server/src/acp-bridge/acp-connection.ts`). The package only adds
  14 MB to the server install.
- `@google/genai` (`^1.52.0` in `packages/video-production`, latest 3.12.0)
  has one consumer, the `pi-veo` renderer. Version 3.0.0 removed
  `generateVideos` for Gemini API keys, so the call always throws. Google also
  lists the Veo 3.1 preview models behind that API as shut down on 2026-10-22
  (not confirmed by a live call). The renderer needs a new video API, not only
  a new SDK version.
- The `@modelcontextprotocol/sdk` override that
  `bump-runtime-security-advisories` adds is not needed once it is applied.
  Nothing depends on the package except an optional peer of `@google/genai`.
  pnpm removes the package, and its whole `express` tree, when the override
  is first resolved.

## What Changes

- Remove `@agentclientprotocol/sdk` from `packages/server` instead of bumping
  it to 2.x (owner decision 2026-12-27, design D1). Correct the comment in
  `acp-connection.ts` that says the SDK stays for its types.
- Remove the `@modelcontextprotocol/sdk` override that
  `bump-runtime-security-advisories` adds to `pnpm-workspace.yaml`. Once that
  change has landed, no package in the lockfile matches it. It is not in the
  tree today.
- Add a unit test that fails if the lockfile ever holds a vulnerable
  `@modelcontextprotocol/sdk`, `proxy-addr` or `body-parser` again.
- Keep `@google/genai` at `^1.52.0` here (owner decision 2026-12-27, design D3).
  `migrate-pi-veo-model` owns the 3.x bump, together with the move of
  `pi-veo render` to a video model that still exists.

Not in this change:

- `pi-veo render`. Google lists its two models as shut down (not confirmed by a
  live call), so it probably fails today and stays that way until
  `migrate-pi-veo-model` lands.
- Two ACP wire-format bugs found during planning (design.md, "Findings
  outside this change"). They exist today and do not depend on the SDK
  version. `fix-acp-config-option-id` owns the v1 bug.
- `@google/genai` 3.6.1 under `@earendil-works/pi-ai`. pi pins it exactly.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. The change removes an unused dependency and an override that matches
nothing. No specified behaviour changes, so it sets `skip_specs: true`.
`acp-agent-sessions` and `acp-update-model` do not name the SDK.

## Impact

- Files:
  - `packages/server/package.json`
  - `packages/server/src/acp-bridge/acp-connection.ts` (comment only)
  - `packages/server/src/acp-bridge/AGENTS.md`
  - `pnpm-workspace.yaml` (one override)
  - `pnpm-lock.yaml`
  - `packages/shared/src/__tests__/lockfile-advisory-floors.test.ts` (new) and
    its row in `packages/shared/src/AGENTS.md`
  - `docs/pnpm-workspace.yaml.AGENTS.md` (via DocScribe)
- Compatibility: ACP traffic does not change. Agents that speak v1 see the
  same bytes, because the SDK was never on the wire path.
- Migration: none. No config, storage or protocol change.
- Rollback: each removal is its own commit. Revert it and run `pnpm install`.
- Docs: none - no user-visible behaviour changes.
- Mockup: skipped - dependency removal only, nothing a user sees changes.

## Discipline Skills

- `doubt-driven-review`: the change drops a security override. Confirm that no
  vulnerable copy comes back before it lands.
- `review-code`: before commit.
