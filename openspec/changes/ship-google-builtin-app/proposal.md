## Why

`add-google-connect` (archived 2026-11-24) shipped the built-in pi-dashboard.dev Google app **empty**: `BUILT_IN = { local: null, remote: null }` (`packages/google-plugin/src/shared/default-clients.ts:19`). Until it is filled, every user must create an own Google Cloud project and OAuth client before connecting a Google account, the friction that change set out to remove. The public pages exist on pi-dashboard.dev, but the privacy policy and terms still carry `[[...]]` legal placeholders and two statements that do not match the app (`site/privacy.html` §5 "Settings → Google → Revoke", §6 unconditional security assessment), so Google verification cannot start. Several code paths would also break on the day the constants land: a dashboard reached only through a tunnel can never accept the data-use disclosure, the return-page switch posts Gmail to the remote client and is offered even when no remote client ships, a Google-side rejection of the built-in client looks like a transient error, `gdrive_pick` blocks for five minutes on a prompt nobody can answer (the picker is not built yet), and nothing stops a placeholder, remote-only or same-project build from shipping.

## What Changes

- **External prerequisite (not code, blocking):** verification kit `openspec/changes/archive/2026-11-24-add-google-connect/google-verification/README.md` Phases 0-5 (identity, two GCP projects, branding, brand + sensitive + restricted verification, CASA only if Google requires it), then Phase 6 Audience → In production. The kit is archived history: the submitted texts (policy, scope justifications — without the not-yet-built file picker) are maintained outside it.
- **Legal pages:** fill every `[[...]]` in `site/privacy.html` and `site/terms.html` with legally reviewed text, correct the mismatching statements (§2 Drive scopes, §5 disconnect path, §6 assessment), republish. From that commit on, the deploy build fails if either page holds a placeholder again (today it only warns, `site/build.mjs:84`).
- **Built-in clients:** set `BUILT_IN.local` (Desktop client of GCP project `pi-dashboard`) and `BUILT_IN.remote` (Web client of `pi-dashboard-remote`, redirect `https://pi-dashboard.dev/oauth/return.html` only). Constants stay `null` until the project is in production.
- **Release order:** `local` first or both together; `remote` never ships alone.
- **Guard test:** each built-in constant is `null` or a real-shaped Google client; `remote` set ⇒ `local` set; local and remote come from different GCP projects.
- **Remote disclosure acceptance:** a browser not on the dashboard host may accept the data-use disclosure when the built-in app is available to it (remote client shipped, return page on); the server records version, time and local/remote (today `PUT /disclosure` is local-only, `packages/google-plugin/src/server/routes.ts:97`). Tunnel-only dashboards can use the built-in app from the release that ships the remote client.
- **Return-page switch:** offered only when the return path would work (remote client shipped, switch on, a non-loopback dashboard address) and a non-restricted product is picked; switching goes back to the choose step with Gmail off, the return-page disclosure line and a note that Gmail can't be added to that account later; the way back to this computer's sign-in stays; a Workspace block shows the client id of the path actually used.
- **Google rejects the built-in client:** a built-in refresh rejected as an unknown/deleted/disabled client fails with the new lease code `client_rejected` and plain words pointing to organisation sign-in (Gmail tools keep that message), not "try again later"; logs `result=client_rejected`. A built-in code exchange rejected the same way ends the sign-in with `client_rejected`; a sign-in Google refuses on its own page can be reported in the dialog (built-in sign-ins only), which offers organisation sign-in.
- **`gdrive_pick` until the picker ships:** one switch `PICKER_SHIPPED = false`; `gdrive_pick` fails at once with `picker_unavailable` (before any token refresh); the picker-token route refuses; the Drive level reads "Files the agent creates"; tool descriptions and the Drive note say picking comes later.
- CHANGELOG + release note; docs.
- Mockup: openspec/changes/ship-google-builtin-app/mockups/2026-12-15-google-builtin-app (in this change)
- **Split out:** the Drive file picker (picker card, `prompt-renderer` slot, Picker API key, CSP for `apis.google.com`) is change `add-google-drive-picker`.
- NON-GOALS: hosted token broker (tokens stay on the dashboard server), new scopes, changes to the own-client (organisation) path, the Drive file picker.

## Capabilities

### Modified Capabilities
- `google-connect`: the built-in app is shipped (scenarios: shipped, placeholder rejected, remote requires local, distinct projects); disclosure acceptance from a remote browser; the return-page switch only when that path works, via the choose step without Gmail; a Google-rejected built-in client reports `client_rejected`.
- `google-drive-tools`: `gdrive_pick` fails immediately with `picker_unavailable` while no picker ships.
- `marketing-site`: published policy pages carry no placeholders.
- `gmail-plugin`: a Google-rejected built-in client reaches Gmail tools with its own message, not the generic `no_client` text.

## Impact

- **Code**: `packages/google-plugin/src/shared/{default-clients,flow-codes,protocol}.ts`, `server/{routes,connect,store,lease,clients,google-oauth,index}.ts`, `client/{ConnectDialog,AccountCard}.tsx`, `client/{connect-errors,types,wizard,products}.ts`, `bridge/runtime.ts`, `i18n.ts` (en + `zh-CN` + `hu`, `npm run i18n:parity`), `bridge/tools/gdrive.ts`, `packages/gmail-plugin/src/bridge/lease-client.ts`, `site/{privacy,terms}.html`, `site/build.mjs`, `.github/workflows/deploy-site.yml`, tests.
- **Secrets**: Desktop (installed-app) client secrets are not confidential (RFC 8252 §8.5). The Web (remote) client secret is embedded too, an accepted risk of `add-google-connect` (return page = public code relay; any site can start a sign-in with the public client). `PI_GOOGLE_REMOTE_RETURN=off` protects only the operator's own dashboard; the global mitigation is Google's review plus disabling the client at Google. GitHub push protection may flag the committed secret: bypass with the documented reason at release.
- **Compatibility / rollback**: own-client accounts unaffected. A build with the constants back at `null` disconnects the built-in accounts of everyone who upgrades to it; published releases keep the public ids. The real kill switch is disabling or deleting the client in Google Cloud: installed dashboards then report `client_rejected` for built-in accounts (Google's exact answer is unverified; if it is `invalid_grant`, accounts show "Sign in again" and the sign-in fails on Google's page). Rotating a client id disconnects every account of the old id (`packages/google-plugin/src/server/clients.ts:105`).
- Docs: packages/docs-site/src/content/docs/mobile-sharing-settings/google-connect-dialog.mdx (built-in sign-in, no own client needed; remote acceptance; return-page switch)
- Docs: packages/docs-site/src/content/docs/tools/connected-apps.mdx (Google without an own OAuth client; Drive files you pick come later)
- Docs: screens (capture target `google-connect-dialog` shows "Continue with Google" once the built-in app ships)
- Developer docs: docs/google-plugin.md (ships empty → shipped; refresh error table; `PUT /disclosure` remote + `browser`; log fields; `/picker-token` refusing) via DocScribe
- **Ongoing obligations**: quota monitoring, annual reverification/CASA if required, `DISCLOSURE_VERSION` bump on data-flow change.

## Discipline Skills

- `security-hardening`: public OAuth client ids/secrets, remote disclosure acceptance (who may consent), Google-rejected client handling.
- `doubt-driven-review`: irreversible public step. Published ids stay public; rotation forces every user to reconnect.
- `observability-instrumentation`: `[google] refresh client=<ref> result=client_rejected`, `[google] disclosure accepted version=<n> browser=<local|remote>` log lines.
