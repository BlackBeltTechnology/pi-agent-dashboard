## Why

`add-gmail-newsletter-filing` let one opted-in automation create filters and move mail without a prompt. The privacy page and the Google OAuth verification text say the user confirms every write. The exception contradicts both, so it must not reach a release.

## What Changes

- **Removed**: the plugin config `newsletterFiling`, the hub-local lane `gmail/unattended` and the unprompted path of `gmail_filter_create` and `gmail_modify`.
- Every Gmail write asks the user again, in every session.
- The archived change `2026-12-27-add-gmail-newsletter-filing` stays as history.
- Non-goal: another way to file newsletters unattended.

## Discipline Skills

- `security-hardening`: restores the confirmation on every mailbox write.
- `review-code`: before merge.

## Capabilities

### New Capabilities
<!-- none -->

### Modified Capabilities
- `gmail-plugin`: "Confirmed writes" and "Gmail filter tools" lose the exception; the five unattended filing requirements are REMOVED.

## Impact

- `packages/gmail-plugin`: `src/server/unattended.ts` and `src/bridge/newsletter-filing.ts` deleted; server, bridge, protocol, config schema and README back to their earlier behaviour.
- `docs/gmail-plugin.md`, `docs/security/tool-call-guards.md`.
- Docs: none - the option had no UI and the end-user docs never described it
- No migration: the option was never released. A leftover `newsletterFiling` key has no effect.
- An automation that relied on the option gets a prompt again, and is refused when nobody answers.
- Rollback: revert the commit.
