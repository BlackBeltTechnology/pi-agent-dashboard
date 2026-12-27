## Why

With an ACP v1 agent that follows the protocol, the model picker stays empty, the current thinking level is not shown, and choosing either one fails with "This agent does not expose model selection" (or "thinking level selection"). ACP v1 names a config option `id`; the v2 draft names it `configId`. Our parser accepts only `configId`, although v1 is the version we request by default.

Evidence, re-checked against current code while planning:

- `parseConfigOption` (`packages/shared/src/acp/update-model.ts:210-211`) rejects an option without `configId`. One rejected option turns the whole update into `unknown`. Confirmed by running `parseSessionUpdate` and the v1 normaliser with both shapes.
- The v1 types use `id` and the v2 types use `configId`, both in `@agentclientprotocol/sdk` 1.8.0 (installed) and in 2.16.1 (latest). The request `session/set_config_option` uses `configId` in both versions.
- A real v1 agent is affected: the published source of `@agentclientprotocol/claude-agent-acp` 0.120.1 sends `id` (`model`, `effort`, ...). In v1 mode it answers a model or effort change only with the option list in the `session/set_config_option` response, without a notification. We read its source; we did not run it.
- Our tests hide the bug: the synthetic v1 fixture `querymt-v1.json` uses `configId`, which is not valid v1.

The bug does not depend on any SDK version, so the owner split it from `upgrade-ai-sdks` (owner decision 2026-12-27).

## What Changes

- Accept the v1 field `id` for config options and map it to `configId` in our model.
- Cover all three places where options arrive:
  - the `config_option_update` notification, which passes through the v1 normaliser
  - the `session/new` response (`packages/server/src/acp-bridge/acp-session-adapter.ts:409`)
  - the `session/set_config_option` response (`acp-session-adapter.ts:306`)

  The two responses call `parseSessionUpdate` directly today. They will pass through the same normalisation as the notification.
- Keep accepting `configId` from a v1 agent, so that an agent that works today keeps working. When both are present, `id` is used (owner decision, this planning session).
- A malformed option list from a v1 agent still never throws; it is ignored as `unknown`.
- Correct the v1 fixture to `id`, and the fake agent that looks options up by `configId` (`fake-acp-agent.mjs:143-147`). Let the fake agent answer a change through the response alone, because no test covers that path today.
- Keep the outgoing request as it is.
- Mockup: skipped - the existing model and thinking controls get their data, nothing new is drawn.

Not in this change:

- The v2 draft mismatches (`initialize` without `info`, `session/set_config_option` without `type`). They matter only with `acp.protocolV2: true`, which is off by default, and can wait until the draft is final.
- Removing an option that the agent no longer lists, and showing the agent's own list of thinking levels. See design.md, "Findings outside this change".

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `acp-update-model`: "v1 to v2 normalisation" covers only the mode option so far, not the name field of config options.
- `acp-agent-sessions`: "Config options and commands bridging" does not say where the options may arrive, and has no scenario for an agent that confirms a change only in the response.

## Impact

- Packages: `packages/shared/src/acp`, `packages/server/src/acp-bridge`.
- Compatibility: no config, storage or browser protocol change. v2 agents see no difference.
- Activation: server restart. A durable ACP session that is already running keeps its old bridge process, so it gets the fix only when a new session is started.
- Rollback: revert the commit and restart the server. There is no data to migrate.
- Related: `upgrade-ai-sdks`. No order between the two.
- Docs: none - a bug fix that restores behaviour `docs/acp-sessions.md` already lists as working, and the end-user docs site has no page about ACP agents.

## Discipline Skills

- `security-hardening`: the parser reads messages from an untrusted agent.
- `review-code`: before commit.
