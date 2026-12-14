# pipeline-trust-wiring.ts — index

`installPipelineTrust({gateway, admission, deps})` → `InstalledPipelineTrust {registry, onOpen, onResponse, snapshot, dispose}`. Mirrors `provisioning-wiring.ts`; kept out of `server.ts`.

## Inputs
- `gateway: PipelineTrustGatewayPort` = `holdsLiveCapability`, `isOperatorSocket`, `operatorSocketCount`, `sendToOperators`, `sendToClient` (a `BrowserGateway` fits).
- `admission: RouteAdmissionDeps` (known folders + `onIndeterminate`); used for `onOpen` and the registry `readmit` dep.
- `deps` = registry deps minus `ladder.operatorCount` (supplied from `operatorSocketCount`) and `readmit` (supplied here: `admitRouteCwd` + `admissionAllows`, token released).

## Behaviour
- `registry.onChange` → `sendToOperators`: `created` → `pipeline_trust_request` (payload fields only); terminal → `pipeline_trust_state`. Never `broadcastToAll`.
- `onOpen(msg, ws)` (`pipeline_trust_open`): drop (count) without live capability / operate tier; validate; admit cwd; `create({origin:"ws"})`; reply `pipeline_trust_reply {clientRequestId, id?, ok, code?}` to `ws` only. Repeat open of pending re-sends the request to `ws`. Admission throw / indeterminate → `cwd_admission_unavailable`; token released.
- `onResponse(msg, ws)` (`pipeline_trust_response`): same drop rule; `deny` → `registry.deny`; `approve` → `registry.approve` (D3 order); reply `{id, ok, code?}` to `ws`.
- `snapshot()` → pending requests as `pipeline_trust_request[]` for a socket just issued a capability.
- NOT registered here: `server.ts` registers `onOpen` / `onResponse` (literal `registerHandler` calls; bus-client verb-completeness scans them) and `browserGateway.setCapabilitySnapshot(snapshot)`. Gateway tests: `__tests__/browser-gateway-pipeline-trust.test.ts`.

See change: dashboard-grant-pipeline-trust.
