# Design

## Context

See proposal.md for motivation. Constraints that shape the approach:

- The google plugin holds Workspace accounts under its own OAuth clients (`packages/google-plugin/src/server/{connect,lease,store}.ts`); its scopes are Workspace-only (`packages/google-plugin/src/shared/products.ts:15`). Those tokens lack the `cloud-platform` scope and belong to another OAuth client, so gcloud cannot use them.
- `ctx.oauth.startFlow` already gives plugins a server-held flow with status, input and cancel (`/api/provider-auth/flow/:flowId`). An `auth_url` event opens a browser on the host (`packages/server/src/auth/begin-flow.ts:149`, default true); an `info` event with `links` does not (`packages/server/src/auth/provider-auth-adapter.ts:427`). A flow must show its first step within 15 s (`provider-auth-adapter.ts:47`) and lives 10 min (`:43`).
- pi's Vertex provider reads `GOOGLE_APPLICATION_CREDENTIALS` from the stored provider `env`, else the shared ADC file (`node_modules/@earendil-works/pi-ai/dist/providers/google-vertex.js:69`, `dist/api/google-vertex.js:328`).
- `detectMethod` today reads any stored `GOOGLE_APPLICATION_CREDENTIALS` as the key-file method (`packages/shared/src/provider-env-catalog.ts:393`).
- pi runs `tool_call` handlers in load order; the first block wins and a throwing handler blocks (`docs/security/tool-call-guards.md:7`). It ignores `CLOUDSDK_CONFIG`.

### Spike results (gcloud 595, macOS; throwaway page, removed)

| Question | Result |
|---|---|
| Login works without a TTY (link on output, code on stdin) | Yes, up to Google's page; link in about 0.3 s |
| Refused code | Exit 1 (`invalid_grant`). The process ends, so every retry needs a new link |
| Cancel and timeout leave no process | Yes, when the process group is killed |
| gcloud missing | `ENOENT` at start |
| Account + project separate per configuration | Yes (made-up accounts, config only) |
| Real sign-in end to end | Yes, two Workspace accounts, code pasted into a web page |
| Two real accounts at once, commands in parallel | Yes, one `projects list` each through its own configuration (2.4 s and 1.7 s) |
| Per-account credentials file | Written at sign-in, mode 600; Google's auth library gets a token from it for both accounts |
| Sign-in changes the shared ADC file | No |
| Number of projects | One account has 273, listed in 2.2 s → the project choice needs search |
| Which account signed in | `--no-activate` and `--brief` print nothing. Under a temporary configuration gcloud writes the account there and the default stays (checked with a made-up key file, same final login step) |
| Sign-out under another configuration | The user's own configuration keeps its account (made-up account; `gcloud auth revoke` otherwise empties it) |
| Vertex AI answers with the per-account file | Yes: token count on `gemini-3-flash-preview` and `gemini-3.1-pro-preview`, location `global`, plain request as pi sends it |
| Quota project | Not needed: Google charges the project named in the request (`consumer=projects/<that project>`), with and without the quota header |
| Vertex failures a user will meet | `SERVICE_DISABLED` (API off), `BILLING_DISABLED`, 404 (model not offered to this project or region) |

No row is open; D4 is confirmed. Not tested: sign-out (`gcloud auth revoke`), Windows, Linux.

## Goals / Non-Goals

**Goals:** gcloud stays the single owner of credentials, accounts and the default; one sign-in path for every browser; no change to a host's gcloud state from merely viewing the page.

**Non-Goals:** a sandbox around gcloud; hiding accounts from sessions; managing Docker or remote-machine gcloud.

## Decisions

### D1. gcloud owns the credentials; the dashboard drives its login (durable)

**Context.** gcloud needs a credential with Google Cloud access, and must renew it by itself during long commands.
**Choice.** Run `gcloud auth login --no-launch-browser` under a temporary configuration (`--configuration=pi-signin-<random>`, created with `--no-activate`), publish the link, write the pasted code to stdin. gcloud then writes the account into that configuration only, which tells the dashboard who signed in and leaves the default alone. The temporary configuration is deleted afterwards. Its name is recorded in the plugin store first; at start the server deletes only leftovers recorded there, so a second dashboard or a user's own configuration is safe. The dashboard stores no Google Cloud token.
**Rejected.**
- *`--no-activate` on the login:* gcloud then never says which account signed in, so a renewed account cannot be told apart.
- *A "Google Cloud" product in the plugin's own OAuth, handed over with `auth/access_token_file`:* tokens last about an hour and gcloud cannot renew them; needs `cloud-platform` on the plugin's app, which complicates its Google verification.
- *Writing our refresh token into gcloud's store:* relies on hidden commands and gcloud's private database.
- *Loopback sign-in for local browsers:* saves a paste but adds a second path that remote browsers cannot use. The user asked for the code flow.

### D2. A list row is a gcloud configuration (durable)

**Context.** Several accounts need a name, a project and a per-command switch that agents and terminals share. One account can already sit in several configurations the user made himself.
**Choice.** One row per named configuration that has a user account; the default is gcloud's active configuration; `--configuration=<name>` selects per command. A signed-in account no configuration uses gets its own row with a suggested name; the configuration is created on the first save, never on view, always with `--no-activate` (gcloud activates new ones by default). gcloud is the source of truth; the plugin store keeps only the names of configurations it created.
- *Name:* chosen when the account is added, not changed later. gcloud refuses to rename the active configuration, and scripts refer to names.
- *First account:* when the active configuration has no account, saving activates the new one.
- *Signing in again* with a listed account renews its credential; every row of that account keeps name and project.
- *Sign-out* revokes the account under a temporary configuration, because gcloud otherwise empties `core/account` in the active one. It deletes only configurations the dashboard created and leaves the user's own as "Sign in again" rows. gcloud refuses to delete the active configuration, so the chosen new default, or gcloud's own `default` (created when missing) when no account is left, is activated first. The dialog names every configuration affected.
- Service-account configurations are listed read-only.
**Rejected.** *One row per account, mapped to one of its configurations:* the mapped name and project would change with the default. *`--account` + `--project` flags:* two values to keep in step and no place for the name. *A `CLOUDSDK_CONFIG` folder per account:* terminals and existing logins would not see the accounts.

### D3. Cloud commands run silently only when fully understood (durable)

**Context.** gcloud has about 17,800 commands (6,000 outside alpha/beta) and agents write free-form shell. A list of dangerous commands cannot be complete.
**Choice.** A `tool_call` hook in the plugin's bridge covers `bash`, `powershell`, and context-mode's shell calls (`ctx_execute` with a shell language, `ctx_batch`), the set `packages/openspec-pipeline/src/tick-guard.ts` already reads. `classifyCloudCommand(command, shell)` returns `none`, `read` or `ask`:

1. **Is it mentioned at all?** `gcloud`, `gsutil` or `bq` anywhere in the text, in any letter case and with quotes and backslashes removed first, not next to a letter, digit, `_` or `-`; a following `.` counts only for `.cmd`, `.exe`, `.ps1`, `.py`. Also `docker-credential-gcloud` and `git-credential-gcloud`. No → `none`. So `add-gcloud-accounts` and `gcloud.ts` are no mention; `"$(gcloud …)"` and `gcl"oud"` are. From here on everything not explicitly allowed asks.
2. **Is every character understood?** Plain words, single-quoted strings (any content), double-quoted strings without `$` or backtick, and the joiners `|`, `&&`, `||`, `;`, newline. Redirections only to `/dev/null` and `2>&1`. Any `$`, backtick, `<`, other `>`, `(`, `{`, single `&`, `|&`, unquoted `#`, backslash-newline or shell keyword asks. PowerShell: words of letters, digits and `-_=./:,@`, single-quoted strings, `|`, `;` only.
3. **Is every program on the line allowed?** Each command must be one of the CLIs (step 4) or on a short text list: `cat`, `cd`, `cut`, `echo`, `grep`, `head`, `jq`, `ls`, `pwd`, `rg`, `sort`, `tail`, `tr`, `wc`; `git` only as `git add|commit|diff|log|show|status`. Each has a list of harmless options; an option not on it asks (`rg --pre`, `sort -o`, `git diff --output`); in PowerShell `ConvertFrom-Json`, `Select-String`, `Select-Object`. Any other program asks, also when it does not mention a CLI: `sh`, `xargs`, `env`, `export`, `sudo`, `eval`. Nothing may be piped into a CLI. An argument inside gcloud's own folder asks. Prefix assignments: only `CLOUDSDK_ACTIVE_CONFIG_NAME` and `CLOUDSDK_CORE_DISABLE_PROMPTS`.
4. **Is the call read-only?**
   - *gcloud:* before the command only known global flags, each consumed with its value. Then walk the shipped **tree of command groups** (not a flat word list: 50 words are both a group and a command); the first word that is not a subgroup at that point must be a read verb: `list`, `describe`, `get-iam-policy`, `search`, `read`, `info`, `version`, `ls`, or `config get|get-value` of `account`, `project`, `compute/region` or `compute/zone`. Every other `config` command asks except `config configurations list` (`config list` prints a stored proxy password).
   - *Flags that ask, anywhere:* any whose name contains `file`, `output`, `dest`, `token`, `credential`, `impersonate` or `log-http`, and `--account` with a service account. gcloud accepts no abbreviated flags.
   - *Credential paths that ask although the verb reads:* any path with a word containing `secret`, `token`, `credential`, `oauth`, `password`, `key` or `authorization-code`, plus `apigee applications` and `container clusters describe` (older clusters carry a key and password). Known harmless ones are allowed by exact path: `secrets list|describe`, `secrets versions list|describe`, `kms keys …`, `iam service-accounts keys list`.
   - *gsutil:* `ls`, `du`, `stat`, `hash`, `version`. *bq:* `ls`, `show`, `head`, `version`. Both with a list of allowed flags in any position, because bq reads its global flags after the verb too. `bq query` asks, because it can delete.
5. An error in the classifier → `ask`.

The group tree (about 18 kB, alpha/beta reuse it) comes from gcloud's own completion data through a checked-in generator script; a group missing from it asks, never runs. The generator also prints read commands gcloud's own definitions mark `read_only: false` or whose help mentions credentials, for review of the credential rule.
**Rejected.** *Denylist of verbs:* a new command would run silently. *Flat group-word list:* `notebooks instances upgrade list` would count as reading. *Shipping all read-only paths:* 220 kB that ages with each release. *IAM Deny or impersonation:* the real barrier, but needs setup in the user's organisation; documented as the stronger option. *Naming the dangerous wrappers (`xargs`, `sh`, …):* two review rounds kept finding new ones, so the programs on the line are an allowlist too.
**Accepted limits.** Scripts, other programs, third-party tools that run commands, names assembled by the shell (`gcl*`, variables) are not seen. A `describe` can show a secret someone put in an environment variable or metadata, and the credential rule knows only the commands it lists.

### D4. Vertex uses the chosen account's own credentials file

Saving stores `GOOGLE_APPLICATION_CREDENTIALS=<gcloud folder>/legacy_credentials/<email>/adc.json` plus project and region. The catalogue's `adc` method gains this as an optional field with the new source `gcloudAccount`: never an input; the pane shows the account's email in its place, never the path; method detection reads a path ending in `legacy_credentials/<email>/adc.json` (either slash, not a `gserviceaccount.com` email) as `adc`, any other path as the key file. gcloud writes the file at sign-in and removes it at sign-out, but does not document it. The spike confirmed it, with no quota project needed. **Fallback** if a later gcloud drops the file: offer only the default account through `--update-adc`.

Readiness is cached by `auth.json`'s stamp only (`packages/server/src/auth/provider-readiness.ts:31`), so a sign-out would go unnoticed. The stamp also covers the files stored entries point to.

A shared Application Default Credentials login stays a choice of its own beside the accounts. A stored setup without the file keeps that choice when it is edited; a new setup preselects the default account.

### D5. The Vertex pane hosts the plugin through a new slot (durable)

**Context.** The sign-in belongs to the google plugin; the Vertex pane is core and may not name a plugin or its routes (`scripts/check-plugin-boundary.mjs`).
**Choice.** New slot `provider-setup-action`: a plugin claims it for a provider id and gets `{ providerId, onDone }`; `onDone({ account })` names the new account so the pane can select it. The action shows whenever the method uses a host login: as the main button when none exists, as "Sign in to another account" otherwise. The google plugin claims `google-vertex` and renders its button + sign-in dialog. No enabled claim → the pane shows today's command. After `onDone` the pane repeats the host detection. Core detection itself reads gcloud's files and needs no plugin.
**Rejected.** *Core calls the plugin route and falls back on 404:* breaks the boundary, and a plugin turned off keeps its routes until restart. *Moving the sign-in to core:* the user wants it in the google plugin.

### Smaller decisions

- D14. Core host detection: signed-in user accounts = `legacy_credentials/<email>/adc.json` files of type `authorized_user`; names and projects = the configuration files; default = `active_config`. The gcloud folder is `CLOUDSDK_CONFIG`, else `%APPDATA%\gcloud` on Windows, else `~/.config/gcloud`. The shared ADC file stays where pi reads it.
- D6. Flow events: `info` with the link, then a `manual_code` prompt. No `auth_url`, so no browser opens on the host.
- D17. `startFlow` wants an OAuth credential back (`packages/server/src/server.ts:5168`); `login()` returns an empty placeholder and `persist` drops it. The plugin keeps the result (email, projects or why they could not be listed) in memory by flow for 10 min; the dialog reads it from the plugin's route once the flow is complete.
- D19. `login()` never forwards gcloud's text: outcomes map to fixed codes, so neither code nor link can reach the flow status, which is not scrubbed for plugin flows (`provider-auth-adapter.ts`, `packageOwner`). It ends at once on the abort signal.
- D7. One sign-in at a time per dashboard; a new one replaces the old. Limits: 15 s to a link and 10 min to a code, the host flow store's own limits.
- D8. The account email is the temporary configuration's `core/account` after exit 0; empty → the dialog reports a failure.
- D13. The project choice is a searchable list (`SearchableSelectDialog`), not a plain dropdown: accounts with hundreds of projects are real. The mockup still draws a dropdown.
- D9. Status comes from the per-account project listing on page open, cached 5 min; "Sign in again" means gcloud has no credential for the account, or answers `invalid_grant` or a reauth error.
- D20. The rows come from gcloud's files (the reader of D14), not from gcloud calls; status and projects load per account afterwards, at most 3 calls at a time.
- D10. All gcloud calls use an argument array (never a shell string). Names, project IDs and emails are checked against gcloud's own formats before use, because on Windows `gcloud.cmd` still goes through `cmd.exe` (`packages/shared/src/platform/exec.ts:60`). Calls use `--quiet`, a timeout and `killProcessGroup` (`packages/shared/src/platform/process.ts:343`, `taskkill /T` on Windows). `CLOUDSDK_AUTH_*`, `CLOUDSDK_CORE_ACCOUNT`, `CLOUDSDK_CORE_PROJECT` and `CLOUDSDK_ACTIVE_CONFIG_NAME` are removed from its environment, `CLOUDSDK_CONFIG` is kept. The binary is found through the shared tool registry with its login-shell lookup (`packages/shared/src/platform/binary-lookup.ts:146`) plus gcloud's usual install folders, so a server started from the desktop finds it. The login-shell lookup does not exist on Windows; there a custom location is set through the registry's existing override, and the "not found" text says so.
- D11. Routes live under `/api/plugins/google/cloud/*` at tier `operate`; the agent tool uses the hub-local-only lane, like `google/accounts`.
- D12. The setting is stored by the plugin; the bridge reads it over the request lane when a command would ask, so a change applies to the next command. No answer → ask.
- D18. New core literals such as `google-vertex` are counted in `scripts/plugin-boundary-allowlist.json`; grown counts are updated with a reason.
- D15. Every session reports a user interface, also a scheduled one, because the bridge routes questions to the dashboard. So "nobody there" is also a question unanswered for 5 min, the limit the plugin's write tools use (`packages/google-plugin/src/bridge/runtime.ts`). Reasons: `declined by the user`, or `nobody answered` + the setting's name.
- D16. For one `gsutil` or `bq` command the account is chosen with `CLOUDSDK_ACTIVE_CONFIG_NAME=<name>`, because they have no `--configuration`; the agent tool says so, and recommends `gcloud storage`.

## Seams under test

- `GcloudCli` (new): the one adapter that spawns gcloud, driven by a fake `gcloud` script. Catches parsing, stdin, kill, timeout and argument mistakes; misses changes in the real gcloud's wording.
- Plugin REST routes `/api/plugins/google/cloud/*` over the fake: accounts, default, sign-out, tiers, redaction; misses rendering.
- `classifyCloudCommand(command)` (new, pure): table of commands to `read` / `ask`; misses commands hidden in scripts, by design.
- Bridge `tool_call` hook: ask, refuse, no UI, setting off; misses pi's own bash parsing.
- `provider-setup-action` slot (new): claim, no claim, plugin turned off; misses real Google.
- `detectHost("google-vertex")` over a temp gcloud folder; misses Google accepting the file.
- `GoogleCloudAccounts` / `ProviderEnvFields` component tests with fetch fixtures.
- Browser E2E on the docker harness with the fake gcloud: sign-in with a pasted code from a non-local address.

## Risks / Trade-offs

- [gcloud changes its login text] → match only the `accounts.google.com` link; none in 15 s fails with a clear message.
- [Vertex AI API or billing is off in the chosen project, or the model is not offered there] → the existing provider test shows Google's message; the pane names the project.
- [The command check has unknown gaps] → accepted by the user after three review rounds: a safety net for ordinary commands. New gaps are added to its table test.
- [Undocumented per-account file moves] → D4 fallback; readiness shows it instead of failing mid-session.
- [An agent with an Owner account does damage through a script or library] → stated in the UI; docs recommend a less privileged account or impersonation.
- [Upgrade blocks unattended gcloud jobs] → release note, reason names the setting.
- [Changing the default affects running sessions and terminals] → stated next to the action.
- [`gcloud auth revoke` may also end the same account's gcloud login on other machines] → unverified; the sign-out text says it may, until a test account settles it.
- [Group tree ages] → an unknown group asks; it never runs silently.
- [Too many questions make people turn the setting off] → common read commands are in the table test; the question offers "Allow for this session" for the same command, account and project; not for deleting, credential or unreadable commands.
- [Signing out breaks a configuration the user made himself] → inherent to signing the account out; the dialog lists those configurations first.

## Migration Plan

No data migration. Deploy: server restart, client build, session reload. Rollback: previous release; gcloud logins, configurations and saved Vertex variables keep working. The setting becomes an unused key.
