## Why

Every Gmail write asks the user, and an unanswered prompt is refused. A scheduled automation that files new newsletters (create a filter, move the existing mail) can therefore never finish without someone at the screen. The user asked for a fully automatic run and accepted that a wrong guess can hide a mail from the inbox until noticed.

## What Changes

- New plugin config `newsletterFiling: {cwd, automation}`, absent by default. It names ONE folder automation that may file newsletters without a prompt.
- New hub-local lane `gmail/unattended`: the server decides from the host-applied `automationRun` stamp and the session's real folder, never from the payload. Fails closed.
- `gmail_filter_create` and `gmail_modify` skip the confirmation for that automation only, within limits enforced in the tool: into one `Newsletters/…` label, newsletter senders only, subject guard added. Outside the limits they refuse; they never prompt.
- Draft, send, reply, trash and filter delete are unchanged, as is every write in every other session.
- Non-goals: a settings UI for the option; unattended creation of labels; other label trees.

## Discipline Skills

- `security-hardening` — an exemption from a confirmation, driven by an agent that reads attacker-controlled mail.
- `review-code` — before commit.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `gmail-plugin`: "Confirmed writes" and "Gmail filter tools" allow the one exception; ADDED the opt-in, who may use it, and its limits for filters and moves.

## Impact

- `packages/gmail-plugin`: `src/server/unattended.ts`, `src/bridge/newsletter-filing.ts` (new); `src/server/index.ts`, `src/bridge/tools.ts`, `src/bridge/lease-client.ts`, `src/shared/protocol.ts`, `src/configSchema.json`, `README.md`.
- `docs/gmail-plugin.md`, `docs/security/tool-call-guards.md`. No docs-site page: there is no UI, and the default behaviour it describes is unchanged.
- No migration. Rollback: remove the config key (every write asks again) or revert the commit.
- Known limit: the guard reads subjects only. A security notice that appears only in the body of a filed sender's newsletter leaves the inbox.
- The Google OAuth verification text says every write is confirmed in a dialog. That holds by default but not with this option on; the text needs review before a release ships it.
