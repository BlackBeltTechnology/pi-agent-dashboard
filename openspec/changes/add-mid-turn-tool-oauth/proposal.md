# Sign command-line tools in from chat

> Re-scoped 2027-01-01, twice: first from "every OAuth tool plus a dashboard-owned mode" to `gh` only, then, after a scan of the session logs, to the tools agents really had to sign in. See design.md.

## Why

Agents use `gh`, `gcloud`, `npm`, `rclone` and `wrangler`. When one is not signed in, the agent's shell has no terminal, and a user on a phone or another computer cannot type on the host. The session logs show the workarounds: logins left running in the background, links fished out of log files, and a login that hung until it timed out after 300 seconds. All of them can be finished from a browser anywhere, if the chat shows the right step.

## What Changes

- **New agent tool `cli_sign_in`:** the agent names one of the supported tools. Its own login runs on the computer where the session runs, and the agent waits for the result and continues in the same turn.
- **Supported tools:** `gh` (sign in, and add access such as `workflow`), `gcloud` (account, and application default credentials), `npm login`, `rclone`, `wrangler`.
- **One chat card, four kinds of step**, depending on the tool:
  - *code:* copy a code and open the page (`gh`);
  - *link:* open the page and approve (`npm`);
  - *pasted code:* bring back the code the page shows (`gcloud`);
  - *pasted address:* bring back the address of the last page (`rclone`, `wrangler`). Not needed when the browser runs on the session's computer.
- The card works from local and remote browsers, opens nothing by itself, and ends as one line with the result.
- **Each tool keeps its own login.** The dashboard never stores or logs a token, a code or a pasted address.
- NON-GOALS: approving a single `npm publish` (npm needs a real terminal for it; its own later change; see design.md, Follow-up); tools that take a typed token or password (`hf`, `zrok`, `docker login`); any login the agent writes itself; `aws`, `az` and others that never appeared in the logs; creating an rclone Google client; the accounts page of `add-gcloud-accounts`; a dashboard-owned credential store.
- Mockup: openspec/changes/add-mid-turn-tool-oauth/mockups/2027-01-01-cli-sign-in-card (in this change)

## Capabilities

### New Capabilities
- `cli-chat-sign-in`: an agent can ask the user to sign a supported command-line tool in through a card in chat and learn the outcome.

### Modified Capabilities

None.

## Impact

- **Code**: `packages/extension/src/` (new `cli-sign-in/` module with one entry per tool, registration in `bridge-handlers/lifecycle.ts`), `packages/server/src/` (new in-memory relay modelled on `sudo-credential/relay.ts`, wiring), `packages/shared/src/{protocol,browser-protocol,ws-message-tiers}.ts` (new `cli_sign_in_*` messages), `packages/client/src/` (card, i18n).
- **Dependencies**: none new. Each tool must be installed on the session's computer.
- **Compatibility**: additive. With an older server the tool answers `unanswerable` at once, with an older client after 2 seconds; in both cases no login starts. A session on another computer needs the same trusted connection as the sudo prompt.
- **Migration / rollback**: no data migration. Rolling back removes the tool and card; finished logins keep working.
- **Related**: `add-gcloud-accounts` manages Google Cloud accounts in Settings and has no sign-in for an agent in mid-turn. The two share the host's gcloud logins and nothing else.
- Docs: packages/docs-site/src/content/docs/tools/connected-apps.mdx (signing in command-line tools from chat)
- Docs: screens (sign-in card)
- Docs: catalog

## Discipline Skills

- `security-hardening`: starts external logins, carries one-time codes and forwards a pasted address to a local listener.
- `observability-instrumentation`: external processes with several ways to fail.
- `doubt-driven-review`: the pasted-address check and who may answer the card.
- `stable-tests`: tests start processes, open ports and wait on timers.
