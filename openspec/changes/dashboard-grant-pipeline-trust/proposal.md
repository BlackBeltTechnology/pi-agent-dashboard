# Proposal

## Why

Granting openspec-pipeline config trust today needs a terminal: `openspec-pipeline trust --grant` refuses unless stdin and stdout are a TTY (`packages/openspec-pipeline/src/trust.ts`). Every config edit (often brought in by a rebase) re-locks the pipeline, and `plan-proposal` / `ship-it` stop at step 0 until the user leaves the dashboard, opens a shell, and runs the command. The dashboard already has a human-only approval channel (capability-gated access prompts) and, in Electron, a main process that an agent cannot drive. Either one can carry the same human decision without a terminal.

A related hole found while mapping the approval paths (worktree-init trust recorded over HTTP from any `networkGuard` caller) is split into the follow-up change `worktree-init-confirm-over-ws`.

## What Changes

- **Agent-triggered request.** New `openspec-pipeline trust --request`. It raises a pipeline-trust request on the local dashboard, found from the environment and the dashboard config (never from the untrusted `dashboard.url`), and waits until the hash is trusted or the request ends. Exit 0 when trusted, 4 otherwise. In interactive runs the skills call it when `trust --check` fails, and fall back to the existing "run `trust --grant` in a terminal" STOP on exit 4. Headless runs are unchanged (`SHIP_IT_BLOCKED.md`).
- **User-triggered surface.** For each folder whose pipeline config is untrusted, the OpenSpec settings page shows a "Pipeline config untrusted" line with **Review & trust**. The button opens the same dialog.
- **Dashboard dialog.** The server re-reads the config from disk and shows the project, the `commandsHash`, and every trusted command and value. Approval needs the typed phrase `trust <hash8>`, matching the terminal, and is sent over WebSocket from an operator socket holding a live prompt capability. This is the same gate as access provisioning, and it works from the cross-origin shell. The server re-resolves and re-hashes from the requesting checkout before it writes, and never shows text supplied by the requester.
- **Electron native dialog only, inside Electron.** While the desktop app runs a server it launched, that server refuses web approvals (`native_only`), so an agent driving a browser tab cannot approve. Electron main takes pending requests from its own server and shows a native message box: project, full hash, the first lines, the remaining count, and Deny (default), Show all and Trust. **Show all** opens a read-only main-owned window listing every line. On Trust, main re-checks that the request is still pending and writes `~/.pi/openspec-pipeline-trust.json` itself. The renderer has no path to the decision. Attached or outlived servers, and everything outside Electron, use the web dialog.
- **Library entry.** `@blackbelt-technology/pi-dashboard-openspec-pipeline` exposes its trust core (resolve, describe, hash, `isTrusted`, `recordTrust`) as a library export, so the server and Electron main hash exactly as the CLI does. If the version they load computes a different hash from the requesting CLI, the request is refused (`hash_mismatch`) and the CLI prints the terminal fallback. The trust store write becomes atomic.
- The terminal `trust --grant` path is unchanged and stays TTY-only.
- Mockup: mockups/2026-12-10-pipeline-trust (in this change)

## Capabilities

### New Capabilities

- `pipeline-trust-approval`: requesting, displaying and settling openspec-pipeline trust through the dashboard (access-prompt dialog and per-folder surface) and through the Electron main-process native dialog.

### Modified Capabilities

- `openspec-pipeline-config`: "Config commands run only after trust". Trust may also be granted by a human through the dashboard or the Electron dialog. `trust --request` is added, and `trust --grant` stays TTY-only.

## Non-goals

- Replacing or relaxing the terminal `trust --grant` path. It stays TTY-only, by the user's choice.
- A hard boundary against a same-user process. The agent runs as the user and can write `~/.pi/openspec-pipeline-trust.json` directly. It can also drive a terminal, or drive or forge a browser tab when the desktop app is not the approver (capability issuance relies on provenance signals, not authentication). Like the TTY check, this change guards against accidental or prompt-injected grants through the supported paths. Only native-only mode (a server launched by a running desktop app) closes the browser-driving path.
- Granting from a remote Electron window or a remote browser into another machine's trust file. The trust file is always the one on the dashboard server's host. Electron main writes it only for the server it launched.
- Changing the access-provisioning registry for folder lines. Pipeline trust gets its own small registry.

## Discipline Skills

- `security-hardening`: untrusted input (requester-supplied cwd, hash and trust-file path), cwd admission, capability gating, verified-proof-only native routes.
- `doubt-driven-review`: the public CLI contract (`trust --request`) and the new trust-core package export.
- `performance-optimization`: none. Git calls become async with a timeout; there is no other latency budget.
- `observability-instrumentation`: the new endpoints (request created, settled, refused and its reason).

## Impact

- `packages/openspec-pipeline`: `src/trust.ts` (`--request`), new library export of the trust core, `package.json` `exports`, and the `plan-proposal` / `ship-it` / `ship-change` skill step-0 text.
- `packages/server`: new pipeline-trust registry, routes and verified-proof native routes; browser-gateway handlers for `pipeline_trust_open` and `pipeline_trust_response`; a dependency on the pipeline library.
- `packages/shared`: new browser-protocol messages, plus `route-tiers.ts` and `ws-message-tiers.ts` entries.
- Build: `"openspec-pipeline"` in Electron's `BUNDLED_WORKSPACE_PKGS`, with `scripts.prepare` stripped from bundled manifests.
- `packages/client`: the pipeline-trust dialog (including the "Approve in the desktop app" state), the OpenSpec settings per-folder untrusted line, and the refusal replies.
- `packages/electron`: a main-process module that takes pending requests from its launched server, shows `dialog.showMessageBox` plus the read-only Show all window (a bundled static page, no preload), and writes trust with a vendored writer. No new preload.
- Docs: packages/docs-site/src/content/docs/openspec-packages/openspec-settings.mdx
- Docs: packages/docs-site/src/content/docs/chat/questions-approvals.mdx
- Docs: screens
- Docs: catalog
