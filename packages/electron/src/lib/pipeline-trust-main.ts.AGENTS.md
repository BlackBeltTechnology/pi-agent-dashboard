# pipeline-trust-main.ts — index

Native (Electron main) approval of pipeline-trust requests. Electron-free; bound in `main.ts` (`startNativePipelineTrust`).

| Item | Detail |
|------|--------|
| `startPipelineTrustMain(deps)` | `launched:false` → inert handle (no timers, no fetch). Else polls `GET /api/pipeline-trust/native/pending` every 2 s (`POLL_INTERVAL_MS`), self-rescheduling. Returns `{ pollOnce, stop }`. |
| Deps (all injected) | `launched`, `getBaseUrl` (`localApiBase`), `proofHeaders` (`localProofHeaders`), `fetch`, `getParentWindow`, `dialog.showMessageBox(parent, opts)`, `createViewerWindow`, `viewerPagePath`, `recordTrust` (vendored), `timers`, `log`. |
| One approval per id | `offered` set; pruned when the server stops listing the id. One box at a time (`active`). No parent window → id not marked, retried next poll. |
| Box | `buildBoxOptions`: project, full hash, first 8 lines, `…and N more`; buttons Deny / Show all / Trust; `defaultId` = `cancelId` = Deny; control + bidi chars → `?`; lines clipped at 240 chars in the box only. |
| Show all | `createViewerWindow`: no preload, `nodeIntegration:false`, `contextIsolation:true`, `sandbox:true`, parent = main window; loads `file:` URL of `renderer/pipeline-trust-lines.html` with `?data=` JSON; navigation + `window.open` denied. Close → box re-shown. |
| 120 s | ONE `AbortController` per approval (`APPROVAL_TIMEOUT_MS`) covers box + Show all; abort → viewer closed, box closed, `denied` posted. |
| Trust | `stillPending`: re-fetch `native/pending`; id present with same `commandsHash`, `mainRoot`, lines → `recordTrust(mainRoot, hash)` → POST `native-result` `trusted`. Stale / unreachable → no write, no `trusted`. Write error → `denied`. |
| Deny / Escape / timeout | POST `native-result` `denied`. `stop()` (app quit) closes windows, posts nothing. |
| Failure policy | Unreachable server, non-2xx, malformed body, bad entries → no dialog, retry next poll, never throws. |

Tests: `packages/electron/src/__tests__/pipeline-trust-main.test.ts` (test-plan #E30–#E34, #X6; #F7 manual).
See change: dashboard-grant-pipeline-trust (D5, D9).
