## Why

With an ACP v1 agent that follows the protocol, the model and thinking pickers stay empty. ACP v1 names a config option `id`; the v2 draft names it `configId`. Our parser accepts only `configId`, although v1 is the version we request by default.

- `parseConfigOption` (`packages/shared/src/acp/update-model.ts:210-211`) rejects an option without `configId`. One rejected option turns the whole update into `unknown`. Confirmed by running `parseSessionUpdate` with both shapes.
- The v1 and v2 types in `@agentclientprotocol/sdk` 1.8.0 confirm the two names.
- Our tests hide the bug: the synthetic v1 fixture `querymt-v1.json` uses `configId`, which is not valid v1.
- Not tested against a real agent.

The bug does not depend on any SDK version, so the owner split it from `upgrade-ai-sdks` (owner decision 2026-12-27).

This is a scoped stub on purpose. Plan it with `plan-proposal` before implementation. The plan must add the spec delta and resolve the `Docs:` line.

## What Changes

- Accept the v1 field `id` for config options and map it to `configId` in our model.
- Cover all three places where options arrive:
  - the `config_option_update` notification, which passes through the v1 normaliser
  - the `session/new` response (`packages/server/src/acp-bridge/acp-session-adapter.ts:409`)
  - the `session/set_config_option` response (`acp-session-adapter.ts:306`)

  The two responses call `parseSessionUpdate` directly, so a fix only in `normalize-v1.ts` would miss them.
- Correct the v1 fixture to `id`, and the fake agent that looks options up by `configId` (`fake-acp-agent.mjs:143-147`).
- Keep the outgoing request as it is: `session/set_config_option` uses `configId` in v1 too.

Questions for planning:

- Keep accepting `configId` from a v1 agent? Recommended: yes, so that an agent that works today keeps working.

Not in this change: the v2 draft mismatches (`initialize` without `info`, `session/set_config_option` without `type`). They matter only with `acp.protocolV2: true`, which is off by default, and can wait until the draft is final.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `acp-update-model`: "v1 to v2 normalisation" does not mention config options yet.

## Impact

- Packages: `packages/shared/src/acp`, `packages/server/src/acp-bridge` (tests and possibly the adapter).
- Compatibility: no config, storage or browser protocol change. v2 agents see no difference.
- Rollback: revert the commit.
- Related: `upgrade-ai-sdks`. No order between the two.
- Docs: TBD during planning (probably none: a bug fix that restores documented behaviour).
- Mockup: skipped - the existing pickers are filled, nothing new is drawn.

## Discipline Skills

- `security-hardening`: the parser reads messages from an untrusted agent.
- `review-code`: before commit.
