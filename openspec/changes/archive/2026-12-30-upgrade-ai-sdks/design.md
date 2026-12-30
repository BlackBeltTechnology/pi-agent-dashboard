## Context

See proposal.md - Why. Facts were checked on 2026-12-27 at `a5e7e83ef` with
pnpm 11.15.1. Spikes ran in `/tmp`, not in the repo.

### ACP SDK

- `git grep agentclientprotocol -- packages scripts` finds one dependency line
  (`packages/server/package.json:80`), one comment
  (`packages/shared/src/acp/update-model.ts:5`) and notes in two test
  fixtures. There is no import, type import or script reference. Outside those
  two directories only the lockfile, archived changes and one research note
  (`docs/research/querymt-agent-backend.md:96`, about other packages of the
  same npm scope) match.
- `acp-connection.ts:11-13` explains why the bridge has its own peer: the
  SDK's `ndJsonStream` has no line cap, no tolerance for non-JSON lines and no
  request timeout. It then says the SDK "stays a dependency for the wire
  types", but nothing uses those types.
- SDK 2.0.0 removed `ClientSideConnection` and `AgentSideConnection`, and
  moved unstable features to `/unstable` entrypoints. No call site here is
  affected.
- The SDK version and the protocol version are independent. SDK 2.x still
  speaks ACP v1 by default (`MIGRATION_STABLE_UNSTABLE.md` in the tarball).

Handshake today (`acp-session-adapter.ts:389-406`): the bridge requests
version 1, or 2 when `acp.protocolV2` is true. It accepts 1 always, accepts 2
only if requested, and fails on anything else.

Our outbound messages, validated with ajv against the SDK's JSON schemas:

| message | v1 in 1.8.0 | v1 in 2.16.1 | v2 draft in 2.16.1 |
|---|---|---|---|
| `initialize` | valid | valid | invalid: `info` missing |
| `session/new` | valid | valid | valid |
| `session/prompt` | valid | valid | valid |
| `session/cancel` | valid | valid | not checked |
| `session/set_config_option` | valid | valid | invalid: `type` missing |
| permission response | valid | valid | valid |

So the v1 wire format we use did not change between SDK 1.8.0 and 2.16.1.

### `@modelcontextprotocol/sdk`

- The lockfile has two dependents: `@google/genai` 1.52.0 (video-production)
  and 3.6.1 (`@earendil-works/pi-ai` 1.11.0). Both list it as an **optional
  peer**. No importer declares it.
- Both genai versions reference it only in `genai.d.ts`
  (`import type { Client }`). Their runtime bundles never load it.
- `express`, `body-parser` and `proxy-addr` are in the lockfile only below it.

Lockfile-only runs on a copy of the workspace:

| step | packages | MCP SDK, `express`, `body-parser`, `proxy-addr` |
|---|---|---|
| committed lockfile | 2301 | present |
| `pnpm update -r --no-save --lockfile-only` | 2293 | present |
| only a `proxy-addr` override added | 2276 | present |
| `@modelcontextprotocol/sdk` override added | 2227 | **gone** |
| that override removed again | 2227 | gone |
| another `pnpm update -r` after that | 2227 | gone |
| lockfile deleted and resolved from scratch | 2218 | gone |

The old copy survives only because pnpm reuses what the lockfile already
holds. Removing the override changes three places in the lockfile: the
override entry and the two peer ranges, which go back to `^1.25.2`.

### `@google/genai`

`packages/video-production/src/render.ts:52-65` is the only consumer:

| call | 1.52.0 | 2.32.0 | 3.12.0 |
|---|---|---|---|
| `new GoogleGenAI({ apiKey })` | default API `v1beta` | `v1beta` | `v1` |
| `models.generateVideos` | sends the request | sends it, logs a deprecation warning | **throws before any request** |
| `operations.getVideosOperation` | present | present | present, but no operation to poll |
| `files.download` | present | present | present |

- Spike with a fake `fetch`: 3.12.0 throws "This method is only supported by
  the Gemini Enterprise Agent Platform (previously known as Vertex AI)" after
  0 HTTP calls. The cause is js-genai commit `3f65d02`, released in 3.0.0.
- Existing tests would not catch this. They inject `clientFactory`, and
  `render.ts` casts the parameters with `as never`.
- Google's video and deprecations pages list `veo-3.1-generate-preview` and
  `veo-3.1-fast-generate-preview` as shut down on 2026-10-22. These are the
  only two models in `MODEL_ALIASES` (`shots.ts:14-19`). Not confirmed with a
  live call (`unverified`): that needs the owner's API key.
- Other 2.0 and 3.0 breaking changes do not apply here: Interactions event
  names and result types (not used), Node >= 22 (the repo already needs more).

## Goals / Non-Goals

**Goals**
- No unused AI SDK in the server install.
- No override that matches nothing.
- No change to ACP traffic.

**Non-Goals**
- Migrating `pi-veo render` to another video API or model.
- Changing the ACP v1 or v2 message shapes.

## Decisions

### D1 — Remove `@agentclientprotocol/sdk` instead of bumping it (owner decision 2026-12-27)

- **Choice:** delete the dependency and correct the comment in
  `acp-connection.ts`.
- **Rejected:**
  - Bump to `~2.16.1`: keeps 14 MB that nothing loads, with releases every few
    days.
  - Replace our peer with the SDK client: loses the line cap, non-JSON
    tolerance and timeouts that protect against an untrusted agent.
  - Keep it as a devDependency for a schema conformance test: useful, but it
    belongs with the wire-format fix below (`fix-acp-config-option-id`), which
    it would guard.

### D2 — Drop the MCP SDK override after the blocker has landed

- **Choice:** remove `@modelcontextprotocol/sdk` from `overrides`. If the blocker
  also landed `proxy-addr` or `body-parser` overrides, remove them as well: their
  packages leave the lockfile together with the SDK. The blocker sets the condition "drop when a
  lockfile regenerated without the override still resolves ≥ the fixed
  version". It is met, because no copy resolves at all.
- **Depends on the blocker's end state:** its MCP SDK override is what removes
  the old copy. The `proxy-addr` override alone does not remove it.
- **If the blocker lands without that override** and the old copy is still
  there, task 2.1 adds `"@modelcontextprotocol/sdk@>=1 <1.32.0": "^1.32.0"` as a
  temporary override and runs `pnpm install`. It stays until task 2.3, which
  removes it together with the blocker's entries. The "before" audit in 2.1
  therefore always runs with the copy gone and the override still present.
- **Guard instead:** a unit test over `pnpm-lock.yaml` fails when a vulnerable
  version from the blocker's audit comes back: `@modelcontextprotocol/sdk` 1.x below 1.32.0,
  `body-parser` 2.x below 2.4.0, `proxy-addr` 2.x below 2.0.8. If the blocker
  lands higher targets, the test uses those. The floors are fixed, so a new
  advisory cannot turn CI red (the reason the blocker rejected an audit gate).
- **Rejected:** keeping the override as a guard. It would hide the fact that
  nothing uses the package, and it needs upkeep.

### D3 — Leave `@google/genai` on 1.x and split the migration (owner decision 2026-12-27)

- **Choice:** no genai edit here. `migrate-pi-veo-model` (a stub, to be planned
  with `plan-proposal`) bumps genai to 3.x and replaces the video call in one
  step.
- **Rejected:**
  - Bump only: the one call we make would always throw.
  - Stop at 2.32.0: it still sends the request, but to models that Google lists
    as shut down.
  - Migrate here: it changes models, prompts, CLI flags, two skills and the
    `video-production-render` spec, and needs paid test renders. That is much
    more than a dependency change.
  - Veo on Google's enterprise platform: users would need a Google Cloud project
    instead of an API key.
  - Retiring `pi-veo render` in favour of the existing `pi-veo export render`
    path to pi-video-gen.

Evidence for `migrate-pi-veo-model` (Gemini Omni Flash, `gemini-omni-1.2-flash`):

- 3.12.0 sends `interactions.create` with an image, a prompt and
  `response_format { type: "video", aspect_ratio, resolution, duration,
  delivery: "uri" }` to `/v1/interactions` (spike with a fake `fetch`).
  Google's REST examples use `/v1beta`; which version serves this model is
  `unverified`.
- With `delivery: "uri"` the flow is create, poll `files.get` until `ACTIVE`,
  then `files.download`. That fits the existing `VeoClient` interface.
- Negative prompts are not supported and must be merged into the prompt.
  Aspect ratios are 16:9 and 9:16. Clips are 3 to 15 seconds, 10 by default.
  Up to 6 reference images are allowed. Effect of `seed` on video:
  `unverified`.

## Seams under test

- `git grep agentclientprotocol` over `packages/` and `scripts/`: catches an
  importer added since planning.
- `node scripts/tsc7.mjs --noEmit`: catches a type import that grep missed.
- `packages/server/src/acp-bridge/__tests__/`: the handshake matrix, v1 and v2
  turns, and host parity against the scripted agent. Misses real agents,
  because the fixtures are synthetic.
- `pnpm-lock.yaml` `packages` keys, read by the new
  `packages/shared/src/__tests__/lockfile-advisory-floors.test.ts`: catches a
  vulnerable `@modelcontextprotocol/sdk`, `body-parser` or `proxy-addr` copy.
  Misses new advisories, which the audit reports.
- `pnpm audit --prod`: catches an advisory that the override was hiding.

## Findings outside this change

Both exist today, with any SDK version.

1. **v1 model and thinking options are lost.** ACP v1 identifies a config
   option by `id`; v2 uses `configId`. `parseConfigOption`
   (`packages/shared/src/acp/update-model.ts:211`) accepts only `configId`.
   For the v1 shape, `parseSessionUpdate` returns `unknown` (confirmed by
   running it), so the model picker stays empty for a v1 agent that follows
   the schema. The v1 fixture `querymt-v1.json` uses `configId` too, which is
   invalid v1 and hides the bug. Owner: `fix-acp-config-option-id` (owner
   decision 2026-12-27).
2. **v2 requests do not match the draft.** `initialize` lacks `info`, and
   `session/set_config_option` lacks `type`. This affects only
   `acp.protocolV2: true`, which is off by default. No change owns this yet; it
   can wait until the draft is final.

## Risks / Trade-offs

- [An importer appears before this lands] → task 1.1 repeats the search.
- [The blocker lands with a different override list] → task 2.1 starts from
  the lockfile, not from this list.
- [A future dependency brings the MCP SDK back at an old version] → the
  lockfile test fails and names it. A fresh resolution picks a current version.
- [`pi-veo render` probably stays broken until `migrate-pi-veo-model` lands] →
  same as today. This change does not touch it.

## Migration Plan

No data, config or protocol migration. Two commits, one per section of
tasks.md. Rollback: revert the commit and run `pnpm install`. Reverting the
SDK removal restores `~1.8.0`. Reverting the override removal restores an entry
that matches nothing.

Published npm and Electron installs resolve `packages/server` with npm. They
lose the ACP SDK at the next release and need no other step.

## Open Questions

None. The owner decided D1 and D3 on 2026-12-27.
