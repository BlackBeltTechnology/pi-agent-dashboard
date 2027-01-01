# Design

## Context

See proposal.md for motivation. Constraints:

- Every tool stores its login on the computer where it runs. Sessions can run on another computer or in a container, so the login runs in the session's bridge, not in the dashboard server.
- The bridge has no pseudo-terminal: `node-pty` is a dependency of the server only (`packages/server/package.json:112`).
- The `prompt_*` road persists and replays questions. The sudo prompt avoids it for that reason with its own in-memory relay: one pending slot per session, control-tier browsers only, replay on reconnect, immediate refusal when nobody can answer (`packages/server/src/sudo-credential/relay.ts`).

### What the session logs show

Scan of 5,430 session files, 2027-01-01. "Login runs" are commands agents started; "blocked" are outputs saying the tool is not signed in, which can include text that only quotes such a message.

| Tool | Login runs (sessions) | Blocked (sessions) | Last seen |
|---|---|---|---|
| `gcloud` | 28 (18), plus 3 (2) for application default credentials | up to 44 | 2027-01-01 |
| `gh` | 5 (4), all `gh auth refresh` for more access | 7 | 2026-12-27 |
| `npm` | 2 (1) | 14, mostly publish approvals | 2026-12-27 |
| `rclone` | 7 (about 5) | 1 | 2026-10-19 |
| `wrangler` | 1 (1) | 0 | 2026-07-10 |

Seen but a different kind of login: `zrok enable` and `hf` (typed token), `docker login` (password on stdin), `coderabbit` and `claude` (status checks only). Never seen: `aws`, `az`, `vercel`, `netlify`, `firebase`, `supabase`.

### Spike (macOS, empty config folders, no terminal; `open` and `xdg-open` replaced by stand-ins that record each call)

| Tool | Result |
|---|---|
| `gh` 2.108.0 `auth login --web --skip-ssh-key --clipboard=false` | Code and link on stderr, then waits. Opens nothing. Refuses when `GH_TOKEN` is set. `auth status --json hosts` exits 0 when signed out: read the JSON |
| `npm` 11.20.0 `login --auth-type=web` | Prints a `www.npmjs.com/login` link, then waits. Opens nothing |
| `gcloud` `auth login --no-launch-browser` | Prints a link and waits for a code on stdin. With stdin closed it crashes; a refused code ends it with exit 1, so every retry needs a new link. `application-default login` behaves the same |
| `rclone` 1.76.1, Dropbox, `config_is_local=true config_auth_no_browser=true --non-interactive` | Opens nothing. Prints `http://127.0.0.1:53682/auth?state=…`, which redirects to the provider. **A request with a wrong state ends rclone** |
| `rclone config update <existing remote>` with the arguments of D6 | Works the same for Dropbox, Google Drive and OneDrive remotes: no extra question, opens nothing, `/auth` redirects to the provider |
| `wrangler` 4.177.0 `login --browser=false` | Prints a `dash.cloudflare.com` link with a `state` and the redirect `http://localhost:8976/oauth/callback`, and listens on `[::1]:8976` only. An answer without the right `state` is refused with 400 |
| `npm publish` with two-factor approval | npm throws instead of waiting when stdin or stdout is not a terminal (`lib/utils/auth.js`), and the link in the error is masked with `***` |

### Spike, completed logins (2027-01-01, Debian container as a remote host, throwaway config folders, no terminal)

| Tool | Exit, output | Result |
|---|---|---|
| `gh auth login` | 0; `Logged in as <account>` | `auth status --json hosts` names the account and the scopes `gist, read:org, repo` |
| `gh auth refresh --scopes workflow`, empty folder | 0; new code, same link, no extra question | `workflow` added, older scopes and account kept |
| `npm login` | 0; `Logged in on https://registry.npmjs.org/.` | `npm whoami` names the account |
| `gcloud auth login` under a temporary configuration | 0; `You are now logged in as [<account>]` | Account readable with `gcloud config get account` under that configuration. `default` stayed active and empty. After deleting the configuration, `config set account` and `print-access-token` work |
| `gcloud auth application-default login` | 0; `Credentials saved to file` and a quota project warning | The exit code of `print-access-token` is enough as the check; no account is named |
| `rclone config update`, Dropbox, pasted address | 0; JSON with an empty `Error`; the callback answers 200 | The remote works. Its token went to the config file only |
| `wrangler login`, pasted address | 0; `Successfully logged in.`; the callback on `[::1]` answers 307 to `welcome.developers.workers.dev`; `127.0.0.1` refuses | `wrangler whoami --json` has `loggedIn` and `email`. The redirect confirms D3: do not follow |

**Expiry:** `wrangler` ends after about 2 minutes, exit 1, `Timed out waiting for authorization code` (D9). `gh` ends after exactly 900 s, exit 1, `context deadline exceeded`. `npm`, `gcloud` and `rclone` were still waiting after 19 minutes. **Linux:** every start behaves as on macOS and opens nothing. **Windows** (Server 2025 on GitHub Actions): every start prints the same link or code, waits and opens no browser; `taskkill /T` ends it and frees the port. `npm`, `npx` and `gcloud` are `.cmd` files there and need a shell to start.

D3, D5 and D6 hold. Not tested: Box remotes, completed logins on Windows. `rclone config reconnect` is not used: in the logs it asked extra questions and failed on end of input.

rclone's shared Google client is being retired ("will stop working during 2026"), so Google Drive works only for a remote that has its own client; only existing remotes are renewed.

## Goals / Non-Goals

**Goals:** one tool and one card for every supported login, from any browser; adding a tool means one entry, not new UI.

**Non-Goals:** see proposal.md.

## Decisions

### D1. Fixed list of tools, one entry each (durable)

`cli_sign_in({ tool, … })` accepts only `gh`, `gcloud`, `gcloud-adc`, `npm`, `rclone`, `wrangler`. An entry holds: the signed-in check, the argument array, the kind of step, how to find link and code, the allowed hosts, and how to read the account afterwards. Three extra arguments, each checked against a closed rule, never free text on the card:

- `scopes` for `gh`: only `workflow`, `gist`, `project`, `read:project`, `read:org`, `write:org`, `admin:org`, `read:packages`, `write:packages`, `delete:packages`, `delete_repo`. The client has the description of each. The check knows that GitHub folds narrower access into broader (`admin:org` covers `write:org` and `read:org`, `project` covers `read:project`, `write:packages` covers `read:packages`).
- `account` for `gcloud`: an email address. Without it, any working login counts as signed in; with it, only that account does. Values starting with `-` are refused, here and for `remote`, so that none can be read as an option.
- `remote` for `rclone`: an existing remote whose type is `dropbox`, `onedrive`, `box` or `drive`.

**Threat covered:** text from a file or page that talks the agent into calling the tool, and files in the project folder. **Not covered:** an agent that already runs arbitrary commands as the user; it could change the user's own config or programs without this tool.
**Rejected.** *Any command the agent passes:* it could put a phishing link in a trusted card. *Watching all shell output for login links:* same risk, and it parses everything.

### D2. A sign-in is a series of steps

Kinds: `code`, `link`, `pasted code`, `pasted address`. Every tool in the logs fits one of them. A sign-in shows one step at a time; each has a number. A refused code ends gcloud, so the bridge starts it again and sends the next step with a new link and the error. A wrong address keeps the tool running and sends the next step with the same link and the error. When an `account` was named, the text also says that another account may have been used, because gcloud ends the same way for both. All steps share the one 15 min limit; D9 covers a tool that gives up earlier.

### D3. Pasted address instead of a tunnel

`rclone` and `wrangler` listen on their own computer, so a remote browser ends on a page that does not load. Its address holds everything the tool needs. The field is always offered after the page was opened; nothing tries to detect where the browser runs. On the session's own computer the tool simply finishes first.

`checkPastedAddress()` accepts the address only when it is `http`, has no user info, its host is `localhost`, `127.0.0.1` or `[::1]`, its port and path equal the tool's redirect address, and its `state` equals the one in the link that was shown. Then the bridge makes one GET, connecting only to the literal `127.0.0.1` or `::1` (wrangler listens on `::1` only), with the port and path of the redirect address and never following a redirect. The check comes first because a wrong state ends rclone.

rclone's own link points to its local `/auth`, which a remote browser cannot open. The bridge requests it under the same rules (loopback literal, port 53682, path `/auth`, no redirect followed) and shows the `Location` it answers with, if D5 allows it.
**Rejected.** *Rewriting the redirect to a public address:* providers accept only the registered one. *`rclone authorize` on a second computer:* needs rclone there and passes a token through the chat.

### D4. Own message road, not `prompt_*`

A pasted code or address must not be persisted, and `prompt_dismiss` cannot carry an outcome: the client shows every closed prompt as "Answered in terminal". Messages, all with a request id:

| Message | From → to | Purpose |
|---|---|---|
| `cli_sign_in_open` | bridge → server → browsers | Can anybody answer? Tool, rclone remote type, computer name. Sent before any login starts |
| `cli_sign_in_able` | browser → server | Sent by every client that knows the card, without asking the user |
| `cli_sign_in_ready` / `_refused` | server → bridge | `_ready` after the first `_able`; `_refused` when none comes within 2 s, which the agent sees as `unanswerable` |
| `cli_sign_in_step` | bridge → server → browsers | Step number, kind, link, code, access ids, error id, end time |
| `cli_sign_in_response` | browser → server → bridge | Step number and the pasted value; the first answer to a step wins, others for that step are dropped. If it cannot be handed to the bridge, the step opens again and the browser says it was not sent |
| `cli_sign_in_renew` | browser → server → bridge | Step number; asks for a new link after the tool gave up (D9). Same rules as a response |
| `cli_sign_in_cancel` | browser → bridge | Ends the sign-in |
| `cli_sign_in_settled` | bridge → server → browsers | Outcome and account |

- `open`, `step` and `settled` name the agent's tool call, so that a step or an ending never shows on a later call.
- The server keeps the `open` data and the current step per session, in memory, for browsers that connect later; after the end it keeps the outcome for 15 min, so a phone that wakes up late still sees it. Pasted values are forwarded inside one call and never kept.
- **The audience is checked once, before the login starts.** A later step is never refused for lack of a browser.
- After a lost connection the bridge sends `open` marked as resumed, then the current step. The server then checks trust only and opens the step for answers again; the bridge ignores a second answer to a step it has already used. A sign-in that ended meanwhile sends `_settled` after the reconnect. When the bridge stays away for 60 s, the server ends the card as failed itself.
- Same audience and bridge-trust rules as the sudo relay, checked at `open` and again before a pasted value is forwarded: control tier, and a remote bridge only when it is trusted. An untrusted one gets `_refused`.
- The server checks every link against D5 again before it reaches a browser; the table lives in `packages/shared`.
- The server advertises a `cli-sign-in` feature on `dashboard_identity`; without it the tool answers `unanswerable` and sends nothing. An older client never sends `_able`.
- All `cli_sign_in_*` frames are exempt from the client's reconnect outbox (`packages/client/src/hooks/useWebSocket.ts:69`), use the bridge's immediate lane (`packages/extension/src/connection.ts:447`) and are listed in the session-owner table (`packages/server/src/identity/ws-message-scope.ts`) and, as `control`, in the tier table (`packages/shared/src/ws-message-tiers.ts`).

### D5. Links only to the tool's own provider

| Tool | Allowed links |
|---|---|
| `gh` | exactly `https://github.com/login/device` |
| `gcloud`, `gcloud-adc` | `accounts.google.com` |
| `npm` | `www.npmjs.com` |
| `wrangler` | `dash.cloudflare.com` |
| `rclone` | the host of the remote's type: `www.dropbox.com`, `login.microsoftonline.com`, `account.box.com` or `accounts.google.com` |

https only, default port, no user info. Anything else ends with `unexpected_output`. The tool's raw text is never shown, returned or logged; `rclone` prints the token it got.

A genuine host is not enough for npm: the registry supplies both the link and the address npm polls for the token, so a hostile registry could pass on a link of its own pending login. Therefore npm runs with `--registry=https://registry.npmjs.org/`. All logins run in a new empty folder, so no project file is read. Removed from the environment: `NODE_OPTIONS`, `npm_config_*` except `npm_config_userconfig`, `GH_HOST`, `BROWSER`, `GH_BROWSER`, `CLOUDFLARE_*`, `WRANGLER_*`, `CLOUDSDK_*` except `CLOUDSDK_CONFIG`, `CLOUDSDK_ACTIVE_CONFIG_NAME`, `CLOUDSDK_PYTHON*` and `CLOUDSDK_PROXY_*`, and `RCLONE_*` except `RCLONE_CONFIG`, `RCLONE_CONFIG_PASS` and `RCLONE_PASSWORD_COMMAND`. rclone also gets `--ask-password=false`, so a locked config fails instead of waiting. What stays says where the user's login is kept or how the program starts; the session's next command must find the same login. A kept path inside the session's project is removed too.

Programs are found through the shared tool registry with its login-shell lookup (`packages/shared/src/platform/binary-lookup.ts:146`), on a `PATH` without `node_modules/.bin` entries and without folders inside the session's project; the login gets the same `PATH`. `wrangler` falls back to `npx --yes wrangler@4` with the same pinned registry; without `npx` the outcome is `tool_missing`.

### D6. Check first, one at a time

- A working login returns `already_signed_in`, except when `gh` is asked for access it lacks or `gcloud` for an account that has none. A token in the environment returns `token_in_environment`, and so does `GOOGLE_APPLICATION_CREDENTIALS` for `gcloud-adc`, because Google's libraries would ignore the new login; a missing program returns `tool_missing`. Checks that print a token (`gcloud auth application-default print-access-token`) use the exit code only.
- One sign-in per session, and one per tool and computer. Bridges are separate processes, so the second rule uses a record `~/.pi/dashboard/cli-sign-in/<tool>.json`, read and written only under a short `proper-lockfile` lock (already used in `packages/shared`), with the bridge's process id, start time and a random instance id, the login's process id and start time, and the temporary gcloud configuration's name. It holds no secret. A record is taken over when its process is gone, or is this process under an older instance id (a reload). Taking over stops the recorded login and deletes the recorded gcloud configuration, no other. The login is stopped only when its start time matches (`probeProcessStart`, `verifyAndKillWindows`, `packages/shared/src/platform/process.ts:643,688`); when that cannot be read it is left alone.
- Limits: 15 s to the first step (60 s for `npx`), 15 min in total.
- Success means exit 0 **and** the entry's check passes. The account is named when the tool knows it; application default credentials do not say whose they are, so that result names only the computer; for rclone it is the remote's name, and its config is never read for more.
- **`gcloud`:** `--no-activate` does not say who signed in, so `gcloud auth login [account] --force --no-launch-browser` runs under a temporary configuration `pi-cli-signin-<random>` created with `--no-activate`, as `add-gcloud-accounts` D1 does with its own prefix. The account is read from it, then it is deleted. The active configuration stays as it is; only when it has no account does `gcloud config set account` write the new one into it. It never points to the temporary one.
- **`gh`:** `gh auth login --hostname github.com --git-protocol https --web --skip-ssh-key --clipboard=false`, or for more access `gh auth refresh --hostname github.com --scopes <list> --clipboard=false`.
- **`gcloud-adc`** replaces the one shared login that Google's libraries and pi's Vertex AI setup use. The card says so before the user approves. The user decided on 2027-01-01 to keep it on these terms.
- **`rclone`:** `rclone config update <remote> config_refresh_token=true config_is_local=true config_auth_no_browser=true --non-interactive`.

### D7. A login never outlives its sign-in

Each login is started as the leader of its own process group; `killProcessGroup` (`packages/shared/src/platform/process.ts:343`) works only then. It is stopped, and the stop awaited, on cancel, abort, the time limit, unexpected output, session shutdown and bridge reload. On shutdown and reload it gets 500 ms before the hard kill, because a stopped session is itself killed after 2 s (`packages/server/src/spawn-process/headless-pid-registry.ts:514`).

- **Server connection lost:** the login waits 60 s for it to come back, then stops. After a reconnect the bridge sends `open` and the current step again.
- **Last browser gone:** the login keeps waiting until its time limit. On a phone, switching to GitHub suspends the dashboard's page; stopping then would break the main use. (durable)
- **Bridge killed hard:** the login can survive until the next sign-in with that tool takes over its record and stops it. Accepted.

### D8. Who can answer, and what the card says

The card names the computer, the service and any extra access, because whoever approves decides which account the agent gets. Rules and states: `mockups/ui-plan.md`.

### D9. Running out of time can be retried

Decided by the user on 2027-01-01, after the spike showed that wrangler gives up after 2 minutes.

- **The tool gives up while the agent waits:** the bridge sends a step of kind `timed out`, without a link. The card shows "Time ran out" with "Get a new link". Only that click starts the login again and sends the next step. The 15 min limit does not move. The countdown shows the earlier of the tool's own limit and the 15 min.
- **The 15 min are over:** the outcome is `expired` and the turn goes on. The line keeps one button, "Try again", which sends the agent a normal chat message in the session, so the agent decides and starts a new sign-in. It carries no link, code or tool output. `gh` giving up at the same moment also counts as `expired`, not `failed`.

**Rejected.** *Restarting by itself:* the link would change while the user approves the old one, and the address they bring back would be refused.

## Seams under test

- `runCliSignIn(entry, io)` (new; the only place that starts a login), driven by one fake program that plays all five tools: parsing, limits, cancel, clean-up. Misses wording changes in the real tools.
- `checkPastedAddress()` (new, pure): table of good and hostile addresses. Misses the tool's own handling.
- The server relay (new): audience, trust, link check, one answer per step, later browsers, nothing stored. Misses rendering.
- The card component with every kind and state. Misses real provider pages.
- The shared link table `isAllowedSignInLink()` (new, pure), used by bridge and server. Misses a provider's own redirects.
- The client's send function and the message tier and owner tables (existing). Miss the relay's own checks.
- Browser E2E on the docker harness with the fake program. Misses real providers.

## Risks / Trade-offs

- [`npx` downloads wrangler] → pinned major version and registry; the same as agents do today.
- [A tool changes its wording] → match only link and code; otherwise `unexpected_output`. Each entry has its own fixture.
- [Pasting an address is unfamiliar] → the card says the page will not load and why; on the session's own computer the sign-in finishes before anyone needs the field.
- [Agent asks for too much GitHub access] → the card names it before the user approves.
- [Someone approves with the wrong account] → the result names it.
- [A fixed port is taken] → outcome `port_in_use`, no retry on another port, since providers accept only the registered one.
- [A hard-killed bridge leaves a login running] → D7; it holds no dashboard secret and ends at the provider's own limit or at the next sign-in.
- [Two sign-ins for one tool, here and in `add-gcloud-accounts`] → each uses and deletes only its own temporary configuration. They share gcloud's credential store, as two terminals do; the last sign-in of the same account wins.
- [The page is asleep when the agent asks] → after 2 s the agent gets `unanswerable` and tells the user; it asks again when the user answers. Waiting for a page that may never wake would block the turn.
- [Chat channels cannot show the card] → `unanswerable`; the agent tells the user what to run.

## Migration Plan

None. Deploy: build the client, restart the server, reload sessions. Roll back to the previous release; logins stay.

## Follow-up

- `npm publish` approvals are the most common npm block in the logs. npm asks only in a real terminal, so this needs a pseudo-terminal in the bridge. The user decided on 2027-01-01 that this gets its own later change.
