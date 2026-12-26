# Proposal

## Why

Agents manage Google Cloud with `gcloud`, but signing it in needs a terminal on the dashboard's own computer. The Vertex AI dialog even tells the user to run `gcloud auth application-default login` there. A user on a remote browser has no terminal, and nothing in the dashboard shows which Google Cloud accounts agents can use.

## What Changes

- **Google Cloud accounts list** on the google plugin's page, below the existing Google accounts: every account gcloud is signed in to on the dashboard host, each with a name, project and status; one is the default. Accounts and configurations made in a terminal are listed too and never renamed or deleted.
- **Sign-in without a terminal:** the server runs gcloud's own login; the user opens Google's page, copies the code and pastes it. The steps are the same from a local and a remote browser. No Google Cloud OAuth app is needed.
- **Several accounts:** adding one never signs out or switches another. Name + project are stored as a gcloud configuration, so `gcloud --configuration=<name> …` uses that account for one command.
- **Agents know the accounts:** a read-only tool lists names, emails, projects and the default.
- **Ask before changes:** an agent's `gcloud`, `gsutil` or `bq` command that is not known to be read-only asks the user first; when nobody answers within 5 minutes it is blocked. One setting turns this off. **BREAKING** for people who already let agents run gcloud: those commands start asking after the upgrade.
- **Vertex AI:** the "gcloud login" method becomes "Google Cloud account": choose any signed-in account, or sign in from the dialog. The terminal command stays only as the fallback when the google plugin is off.
- NON-GOALS: signing in to the Cloud Console website (it uses the browser's own Google session); installing gcloud; service-account or workforce-identity logins in this list; sessions on other machines or in Docker; reusing the plugin's Gmail/Drive tokens (different OAuth app and scopes); per-session account isolation.
- Mockup: openspec/changes/add-gcloud-accounts/mockups/2026-12-26-gcloud-login (in this change)
- Spike: done and removed; results in design.md

## Capabilities

### New Capabilities
- `gcloud-accounts`: sign in, list, name, switch and sign out the Google Cloud accounts of the dashboard host's gcloud, and let agents choose one.
- `gcloud-command-confirmation`: agent-run Google Cloud commands that may change something ask the user first.

### Modified Capabilities
- `provider-env-config`: the Vertex pane offers the signed-in Google Cloud accounts and a sign-in instead of a terminal command; method detection, row text and readiness know those accounts.
- `dashboard-shell-slots`: new `provider-setup-action` slot, so the Vertex pane can host the plugin's sign-in.
- `provider-auth-server`: host detection for `google-vertex` also reports the signed-in Google Cloud accounts.

## Impact

- **Code**: `packages/google-plugin/src/{server,client,bridge,shared}` (new `cloud` modules, routes, i18n en + `zh-CN` + `hu`), `packages/google-plugin/package.json` (`routeTiers`), `packages/server/src/auth/{provider-host-detect,provider-readiness}.ts`, `packages/shared/src/dashboard-plugin/{slot-types,slot-props,manifest-types}.ts`, `packages/dashboard-plugin-runtime/src/slot-consumers.tsx`, `packages/shared/src/tool-registry/definitions.ts`, `packages/shared/src/{provider-env-catalog,rest-api}.ts`, `packages/client/src/components/settings/ProviderEnvFields.tsx`.
- **Dependencies**: none new. Needs the Google Cloud CLI on the dashboard host; without it the section says so.
- **Security**: gcloud keeps the credentials in its own folder, as after a terminal login; the dashboard stores none. The pasted code passes through the server once and is never logged. Agents get the account's full Google Cloud access, as today with a terminal login.
- **Migration / rollback**: no data migration. Existing gcloud logins and configurations are listed, not rewritten. Rolling back leaves gcloud signed in and working; a Vertex setup saved with a chosen account keeps working because it is stored as ordinary variables.
- Docs: packages/docs-site/src/content/docs/tools/connected-apps.mdx (Google Cloud accounts, asking before changes)
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/settings-models-roles.mdx (Vertex AI with a Google Cloud account)
- Docs: screens (google plugin page, sign-in dialog, Vertex pane)
- Docs: catalog
- Developer docs: docs/google-plugin.md, docs/provider-settings.md, docs/security/tool-call-guards.md via DocScribe

## Discipline Skills

- `security-hardening`: credentials, a pasted secret, a child process fed from a remote browser, and a command gate.
- `observability-instrumentation`: new external process with several failure modes.
- `doubt-driven-review`: the command classification and the reliance on gcloud's per-account credentials file.
