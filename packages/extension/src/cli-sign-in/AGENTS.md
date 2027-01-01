# DOX — packages/extension/src/cli-sign-in

Bridge half of the command-line sign-in from chat: the agent tool `cli_sign_in` runs a tool's own login here, its card is in the browser. Spec: `openspec/specs/cli-chat-sign-in/spec.md`.

| File | Purpose |
|------|---------|
| `address.ts` | `checkPastedAddress(pasted, link)`: pure; null unless loopback http, same port, path and `state` as the shown link. `askLoopback(target)`: one GET to `127.0.0.1`, then `::1` on ECONNREFUSED; no redirect followed. See change: add-mid-turn-tool-oauth. |
| `bridge-link.ts` | `createCliSignInLink()`: one sign-in per session, `cli_sign_in_*` messages, 60 s wait for a lost server, resume, ending sent after reconnect, `shutdown()` awaits the stop. Logs event, request, tool, outcome, duration only. See change: add-mid-turn-tool-oauth. |
| `conversation.ts` | `converse()`: start login, show step, pass answer on, start again after a refused code or a renew; 15 min limit; `Ended` carries the outcome. Every login is stopped before it goes on. See change: add-mid-turn-tool-oauth. |
| `entries.ts` | `ENTRIES`: one entry per tool (signed-in check, login args, `findStep`, own limit). `parseRequest()`: closed rule for `scopes`, `account`, `remote`. `remoteTypeOf()`. See change: add-mid-turn-tool-oauth. |
| `environment.ts` | `loginEnvironment()`: drops settings that change provider or registry, project paths and `node_modules/.bin`. `findProgram()`: cleaned `PATH`, then login shell. See change: add-mid-turn-tool-oauth. |
| `login-process.ts` | `startTool()`: own process group, output in memory, awaited `stop()`. `after()`, `deferred()`. See change: add-mid-turn-tool-oauth. |
| `runner.ts` | `runCliSignIn()`: env token → program → check → record → audience → login → verify → clean-up. `LIMITS`. Temporary gcloud configuration `pi-cli-signin-<hex>`. See change: add-mid-turn-tool-oauth. |
| `tool.ts` | `registerCliSignInTool()`: agent tool `cli_sign_in`, guidelines, next-step text per outcome. See change: add-mid-turn-tool-oauth. |
