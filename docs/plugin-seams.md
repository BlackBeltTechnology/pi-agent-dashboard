# Plugin Seams

Authoring guide for plugin server-entry seams: credential
store, OAuth flow start, private bridge→server request/reply lane, editor-pane tabs
(`editor-pane-tab` slot + `ctx.openEditorTab`), and plugin prompt metadata (`pluginMeta`). All
exposed on `ServerPluginContext` from
`@blackbelt-technology/dashboard-plugin-runtime/server`. Worked example:
`packages/demo-plugin` (fixture).
First production consumer: `packages/gmail-plugin` → see [`gmail-plugin.md`](gmail-plugin.md).
Consumers: `packages/craft-web-plugin` (`ctx.serveApp`, `editor-pane-file-handler`, `ctx.dataDir`) → see [`craft-web-plugin.md`](craft-web-plugin.md). `packages/agent-teams-plugin` (lane, `emitEventToSession`, `spawnSession`, session hooks, `shutdownSession`) → see § Consumer: agent-teams.

See change: `expose-plugin-credential-and-oauth-seams`.

## Credential store (`ctx.credentials`)

Namespaced, locked, 0600 credential persistence. File
`~/.pi/agent/plugin-credentials.json`, encrypted at rest (`pi-dashboard-encrypted:v1`,
AES-256-GCM, AAD `pi-dashboard:v1:plugin-credentials`). Key: OS keychain or
`PI_DASHBOARD_DATA_KEY_FILE`. Plaintext files migrate in place at startup. Full format,
key sources, lock states, recovery and threat model: [`credential-vault.md` §12](credential-vault.md#12-encryption-at-rest).
Deliberately NOT `connector-auth.json` (claimed by
`add-connector-layer` with another schema).

Schema `{ "<pluginId>": { "<key>": <record> } }`. Plugin sees OWN namespace only.
Namespace = manifest id, bound by host. No cross-namespace surface.

```ts
const credentials = ctx.credentials; // optional — absent on hosts that do not wire it
await credentials?.set("demo-account", { access: "…", refresh: "…" });
const rec = await credentials?.get("demo-account");   // clone, or undefined
const keys = await credentials?.list();               // keys only, no records
const all = await credentials?.snapshot();            // clone of own namespace, one read
await credentials?.remove("demo-account");
await credentials?.update("demo-account", (prev) => prev && { ...prev, refreshedAt: Date.now() });
```

### API

| Call | Behaviour |
|---|---|
| `get(key)` | Record clone, or `undefined`. Never creates file. |
| `list()` | Key strings only. Never record contents. |
| `snapshot()` | Clone of caller's OWN namespace from one read. |
| `set(key, record)` | Locked whole-file atomic rewrite. |
| `remove(key)` | Locked whole-file atomic rewrite. |
| `update(key, fn)` | `fn` runs INSIDE lock — atomic read-modify-write. Return `undefined` deletes. |

Reads (`get`/`list`/`snapshot`) unlocked. Safe: file only replaced by atomic
rename; read never creates file. Writes (`set`/`remove`/`update`) share the
`locked-json-file.ts` lock with `auth.json`.

Locked store (no usable data key):
- Encrypted file: `get`/`list`/`snapshot` and writes reject `store_locked`. Error carries `reason`.
- Plaintext file, no key: reads work. Writes reject `store_locked`.
- Locked file never overwritten, never quarantined. Remedy text: `credential-vault.md` §12.4.

### Limits and errors

- Keys 1–200 chars. Reserved keys `__proto__`, `constructor`, `prototype` rejected.
- Records plain JSON objects ≤ 64 KiB serialized.
- ≤ 256 keys per namespace. ≤ 2 MiB per namespace.
- `PluginCredentialError` codes: `invalid_key`, `invalid_record`,
  `record_too_large`, `too_many_keys`, `namespace_too_large`, `store_locked`.

`update` is the only atomic read-modify-write. Concurrent `get`+`set` races.

## OAuth flows (`ctx.oauth.startFlow`)

Start a plugin sign-in through the host flow store. Returns `{ flowId }`; the
`flowId` is served by the host's `/api/provider-auth/flow/:flowId` routes.

```ts
const { flowId } = await ctx.oauth!.startFlow({
  key: "default",
  loginFlow: myLoginFlow,              // PluginOAuthLoginFlow
  persist: (credential) => credentials!.set("account", { ...credential }),
});
```

- Flow `provider` = `plugin:<pluginId>:<key>`. Second start with same plugin key
  supersedes the first.
- Rejects with `PluginFlowStartError` codes `start_timeout` | `login_failed`.
- `persist` receives the object `login()` resolved with, UNTOUCHED — no
  normalisation. Extra fields (`sub`, `email`, `grantedScopes`) preserved.
  Each flow has its own `persist` closure; concurrent flows do not race.
- Start handshake bounded by `FLOW_START_TIMEOUT_MS` = 15 s.
- Registry-independence: flows whose provider starts `plugin:` skip the
  `await registryReady` (pi-ai provider registry) wait, so plugin sign-in works
  even when the LLM registry is slow or failed to build.
- Flow TTL 10 min. Flow input NEVER logged.

### Serving the flow

| Route | Method | Action |
|---|---|---|
| `/api/provider-auth/flow/:flowId` | `GET` | status |
| `/api/provider-auth/flow/:flowId` | `DELETE` | cancel |
| `/api/provider-auth/flow/:flowId/input` | `POST` | answer pending prompt |

Client helper `oauthFlowClient` (`status` / `input` / `cancel`) wraps these, so
plugin clients never hard-code paths. Render the flow with the `ui:oauth-flow`
primitive — `packages/demo-plugin/src/client.tsx` is the working consumer.

### Loopback callback (`createLoopbackCallback`)

One-shot OAuth redirect listener for plugin server entries. Import from
`@blackbelt-technology/dashboard-plugin-runtime/server`.

```ts
import { createLoopbackCallback } from "@blackbelt-technology/dashboard-plugin-runtime/server";

const cb = await createLoopbackCallback({ path: "/callback", timeoutMs: 300_000, signal });
// cb.redirectUri → http://127.0.0.1:<port>/callback
// cb.state       → generated by helper (32 random bytes, base64url)
const { code } = await cb.waitForCode();
cb.close(); // idempotent
```

- Binds `127.0.0.1` on port 0 (ephemeral). Generates `state` itself — avoids a
  late-registered state.
- Only `GET <path>` counts. Other paths → 404; helper keeps waiting.
- State check comes FIRST:
  - missing/mismatched `state` → 400, helper keeps waiting. A stray or hostile
    local request cannot kill the flow — including one carrying `error=`.
  - matching `state` + `error=` → rejects with `error` / `error_description`.
  - comparison length-checked before `timingSafeEqual`.
  - match → static completion page, resolves with `code`, closes.
- `close()` idempotent. Timeout and abort reject and close.
- Local-only. Remote dashboards use the `manual_code` paste fallback instead.
- Pure `node:http`. No dashboard server import.

## Request/reply lane (bridge ↔ server)

Private request from a plugin bridge entry (pi tool) to its plugin server entry.
Never rides `pi.events`. Replies resolve a Promise held only by the caller.

### Bridge side

```ts
import { requestPluginServer } from "@blackbelt-technology/dashboard-plugin-runtime/bridge";

const reply = await requestPluginServer("demo", "demo/echo", { text });
// reply.ok === true → reply.result ; false → reply.error code/message
```

- Core bridge installs a Promise-returning fn at
  `Symbol.for("pi-dashboard.pluginRequest")` on `globalThis` while connected.
- Symbol absent (old extension, or not running under dashboard) →
  `{ ok: false, error: "unavailable" }`.
- `requestPluginServer` RESOLVES, never rejects. Always check `reply.ok`.

### Server side

```ts
ctx.registerPiRequestHandler?.("demo/echo", async (payload, { sessionId }) => {
  // authorize on payload — sessionId is "some session of this user"
  return `echo: ${String((payload as { text?: unknown })?.text ?? "")}`;
});
```

- One handler owner per `(manifest pluginId, type)`. Duplicate registration throws.
- Registry separate from fire-and-forget `registerPiHandler` — those handlers
  (`mcp_token_minted`, …) untouched.
- `sessionId` from the socket key, never from the payload.
- Handler throw → reply `error` = message only, never the stack.

### Error codes and caps

- Request cap 256 KiB; reply cap 256 KiB (serialized UTF-8 bytes).
- Error codes: `no_handler`, `timeout` (15 s), `disconnected`,
  `request_too_large`, `reply_too_large`, `reply_not_serializable`,
  `unavailable`. Plus `request_not_serializable` (bridge-side).
- Reply sent host-internally — NOT the priority-gated `sendExtensionMessage`. A
  reply answers a request the same session's bridge made, on that session's
  socket, so it is sent for plugins of any priority.

```mermaid
sequenceDiagram
  participant T as plugin bridge (tool)
  participant X as core bridge (extension)
  participant S as host server
  participant P as plugin server handler
  T->>X: globalThis[Symbol.for("pi-dashboard.pluginRequest")](pluginId,type,payload) → Promise
  X->>X: size check ≤256KiB; requestId=uuid; pending.set(requestId,{resolve,timer 15s})
  X->>S: {type:"plugin_request",requestId,pluginId,messageType,payload}
  S->>S: lookup requestHandlers[(pluginId,type)] (single owner)
  S->>P: handler(payload,{sessionId})  (sessionId from socket key)
  P-->>S: result | throw
  S->>S: serialize + size check
  S->>X: host sends {type:"plugin_reply",requestId,ok,result|error}
  X->>T: resolve({ok,result|error})
```

## Editor-pane tabs (`editor-pane-tab` slot)

React-only slot, multiplicity many, predicate input never. Addressed by path prefix, never filtered by predicate.

Claim fields: `component` (tab body), `pathPrefix`, optional `labelComponent` (tab-strip label).

- `pathPrefix` matches `^[a-z][a-z0-9-]{1,31}$` (`PANE_TAB_PREFIX_RE`). Reserved: `diff|term|url|live` — always built-in viewer, never claimable.
- Tab path = `<pathPrefix>:<rest>`. Viewer kind `plugin`.
- Body props `EditorPaneTabProps` `{ path, session, isActive, onClose }`. Label props `{ path, session }`.
- Label stays mounted for background tabs. Body renders while active.
- Unclaimed or disabled prefix → `PluginTabUnavailable` placeholder (`"Tab unavailable (<prefix>)"` + Close). Never reaches `/api/file`.
- Cross-plugin duplicate `pathPrefix` fails registry generation, naming both plugins.
- Registry hash includes `pathPrefix` / `labelComponent`.
- Pane hydration drops only unknown-viewer entries per entry (`dropUnknownViewers`). Structure stays all-or-nothing.

See change: `add-browser-editor-pane-tab`.

## Opening plugin tabs

ONE navigation opens one or more tabs: `/session/<id>/editor?tab=<path>[&tab=...]`.

- Helper `openPluginTabRoute(navigate, sessionId, paths[])` (`packages/dashboard-plugin-runtime/src/editor-pane-tab.tsx`). Stamps fresh history-state `openNonce`. Identical re-open after close still re-applies.
- `SplitRouteSync` bridges `?tab=` into the split via `openPluginTab(path)` (focus-or-add, last path ends active).
- Virtual paths excluded from file-watch set (`openPathsKey`).

## Server-initiated tab open (`ctx.openEditorTab`)

```ts
ctx.openEditorTab(sessionId, path); // path under an OWN editor-pane-tab prefix
```

- Own prefix only. Prefixes derived from manifest claims by host, passed as `ownedPaneTabPrefixes`. Foreign prefix → throws.
- Broadcasts core WS message `editor_tab_open { sessionId, path }`.
- Client acts only on current route `/session/<sessionId>` or `/session/<sessionId>/editor`. Other routes ignore, no navigation.
- Agent session id comes from request-lane meta (socket key), never payload — see "Request/reply lane".

## Plugin prompt metadata (`pluginMeta`)

Plugin-namespaced data on PromptBus dialog requests. Core keys (`message`, `toolCallId`) stay core-owned.

```ts
ctx.ui.confirm({ message: "Take over browser?", pluginMeta: { pluginId: "browser", kind: "browser-takeover", instanceId } });
```

- `ctx.ui.*` opts accept `pluginMeta` (`packages/extension/src/prompt-meta.ts`). Plain JSON object, ≤ 2048 UTF-8 bytes serialized.
- Copied into prompt `metadata.plugin`. Invalid (non-plain, unserializable, oversize) dropped with warning. Prompt still raised.
- Never overrides `message` / `toolCallId` / `kind`.
- Client copies into interactive request `params._pluginMeta`. Exposed in plugin context `InteractiveUiRequestSnapshot`.
- Example: browser takeover `{ pluginId: "browser", kind: "browser-takeover", instanceId }`.

See change: `add-browser-editor-pane-tab`.

## Host read seams (`getPiResources` / `onPiResourcesInvalidated`)

Optional, additive. Absent → plugin route returns 501. See change: add-skill-atlas-screen.

- `getPiResources?(cwd?: string, opts?: { fresh?: boolean }): Promise<PiResourcesResult>`.
  - Type `GetPiResourcesFn` (`packages/dashboard-plugin-runtime/src/server/server-context.ts`).
  - Default: cached → as is; stale → one background refresh; cold miss → await.
  - `fresh: true` → scan started after call. Host awaits in-flight scan that predates call, then rescans.
  - Returns raw scan result (no provenance join).
  - Missing `cwd` → `process.cwd()`.
- `onPiResourcesInvalidated?(handler: (cwd: string | undefined) => void): () => void`.
  - Type `OnPiResourcesInvalidatedFn`.
  - Fires on watcher invalidation (`cwd`, `undefined` = global) and on `commands_list` arrival (cwd from session).
  - Per-subscriber try/catch. Returns unsubscribe.

Consumer: `packages/skill-atlas-plugin` (see [`skill-atlas.md`](skill-atlas.md)).

## Lazy claim modules (`module`)

Lazy-load a claim's `component` into its own chunk. Additive, optional. See change: lazy-plugin-claim-modules.

Manifest (`PluginClaim`, `packages/shared/src/dashboard-plugin/manifest-types.ts`):

- `module?: string`. Package-relative path. Starts `./`. No `..` segment.
- Requires `component`.

Generator (`packages/dashboard-plugin-runtime/src/vite-plugin/index.ts`):

- Claim with `module` → no static import of `component`.
- Emits `Component: lazyClaim(() => import("<spec>"), "<component>")`.
- Import spec: `<pkg>/<subpath>` if `package.json#exports` has exact subpath key targeting module file. Else path relative to generated file, ext stripped.
- `predicate`, `shouldRender`, `labelComponent` stay static from main client entry.
- `module` included in registry hash (`deterministicSerializePlugins`, `packages/dashboard-plugin-runtime/src/server/loader.ts`).

Generation FAILS (error names plugin, slot, component, module) when:

- Module file missing.
- Module lacks named export `component`.
- Main client entry also exports `component` (named, `export { X } from`, or `export *` resolving to module file).

Production build FAILS (vite `renderChunk`) when lazy module lands in registry's own chunk. Error lists static importers. Cause: eager code imports module.

Runtime:

- `lazyClaim(load, name)` in `packages/dashboard-plugin-runtime/src/lazy-claim.tsx`. Exported from runtime barrel.
- Memoized `React.lazy` keyed `(loader, name)`. Module fetched once per page.
- Render path: `SlotErrorBoundary > Suspense(fallback) > CurrentPluginLayer > Component`.
- Failed load contained to that claim. Siblings render.

Fallback per render site:

- `renderClaim` (`slot-consumers.tsx`): optional `fallback` arg, default `null`. `ContentClaimSkeleton` for `shell-overlay-route`, `content-view`.
- `renderPaneClaim` (`editor-pane-tab.tsx`): `null`.
- `ToolCallStep.tsx`: `null`.
- `CustomEntryRow.tsx`: default `CustomEntryCard`.

When to use:

- Lazy: surfaces opened on demand (settings, overlay routes, content views, editor tabs, command routes). Components ≳10 KB raw with exclusive deps.
- Eager: session-card badges/chips, predicates, catalogs, composer-inline claims, hot sidebar sections, small chat-history renderers (suspense gap visible).

Author rules:

- Do NOT export lazy component from plugin main client entry.
- Do NOT import `module` from eager code.
- Secondary heavy children: `lazy()` inside plugin. Example: flows `FlowEditMenu.tsx` lazy-loads `FlowEditPopover`.

Compatibility:

- Plugin adopting `module` needs dashboard shipping this change. Set `engines`/peer floor to that dashboard version.
- Older dashboard ignores `module` → build fails `does not export`. Loud, not silent.
- Rollback: remove `module` from manifests. Restore barrel exports (main client entry re-exports `component`).

First-party adoption (lazy):

- settings-section: apple-tools, automation, blackhole, browser, chat-gateway, context-mode-settings, cost-estimator (+ CostView command-route), flows (FlowsSettings), goal, grammar, quota, roles, subagents, system-one.
- shell-overlay-route: AutomationBoard, AutomationRunMonitor, GoalsBoardClaim, GoalDetailClaim, KbSettingsClaim, FolderMcpPage, SubagentPopoutClaim.
- mcp-client: McpSettingsClaim (settings).
- blackhole: PipelineDetailView (content-view).
- browser: BrowserPaneTab (editor-pane-tab).
- flows: FlowDashboardClaim (content-header-sticky; pulls FlowGraph dagre/d3/lodash), FlowYamlPreviewClaim, FlowInputWiringClaim, FlowWriteToolRenderer.
- Already lazy before this change (unchanged): gmail, hermes-memory, skill-atlas heavy parts.

Known follow-up (not in this change): `yaml` (~98 KB raw) still in entry via client `FrontmatterProperties` + flows `flow-idle-state.ts`.

## Editor-pane file handlers (`editor-pane-file-handler` slot)

React slot, multiplicity many. Attaches to real workspace files by extension. Mode switch per tab; core owns writes, conflicts, eviction, guards. See change: add-editor-pane-file-handlers (D1–D5).

Claim fields (`PluginClaim`, validated by `manifest-validator.ts`):

| Field | Req | Rule |
|---|---|---|
| `component` | yes | handler body (may be lazy `module`) |
| `id` | yes | `^[a-z][a-z0-9-]{0,31}$`, unique per plugin |
| `extensions` | yes | non-empty; each `^\.[a-z0-9][a-z0-9+-]{0,15}$` (`FILE_HANDLER_EXT_RE`) |
| `mode` | yes | `preview` \| `edit` |
| `label` | yes | ≤ 40 chars |
| `keepAlive` | no | `{max: 1..3}` |
| `maxBytes` | no | ≤ `HANDLER_MAX_BYTES` (128 MiB) |
| `firstOverwriteNotice` | no | ≤ 300 chars |
| `validator` | no | `true` = saves need registered validator (fail closed) |
| `copySuffix` | edit: yes | `^[a-z][a-z0-9-]{1,31}$` |
| `siblingExtensions` | no (edit only) | non-empty; each same rule as `extensions`; disjoint from `extensions`; no duplicates. Native-format exts a save may create next to tab file (`write-binary?mode=copy&siblingExt=`). Older runtime drops unknown key silently → client routes native saves to device download. See change: extend-craft-web-to-all-apps (D6). |

- Rejected: text-backed (`isUnclaimableHandlerExt` → `isTextBackedExt`, from `fileKind`) or frozen deny list `HANDLER_DENIED_EXTS` (`packages/shared/src/file-kind.ts`).
- Deny groups: secrets (`.env` `.npmrc` `.pem` `.key` `.pfx` …), scripts (`.ps1` `.bat` `.cmd` `.vbs` …), plain text (`.patch` `.diff` `.jsonl` `.ipynb` `.lock` `.srt` …).
- Deny list fixed. Claimable set does not shift when `fileKind` learns a kind.
- Text saves stay on `/api/file/write`.
- Unknown extensions claimable (`.drawio`, `.psd`).
- Two plugins may claim same extension; switcher lists both.
- Ordering: plugin `priority` → plugin id → claim id.
- Tab state: `handlerMode: "<pluginId>/<claimId>"` in `editor-pane-state`; unset = built-in view.
- Handler modes only in session-scoped panes; files outside session cwd → "outside the session folder".

`FileHandlerProps` (`@blackbelt-technology/pi-dashboard-shared/dashboard-plugin`):

```ts
interface FileHandlerProps {
  cwd: string; path: string; session: DashboardSession | null; isActive: boolean;
  snapshot(): Promise<{ bytes: ArrayBuffer; size: number; mtime: number; sha1: string }>;
  save(bytes: ArrayBuffer, opts: { target: "overwrite" | "copy" } | { target: "sibling"; ext: string }):
    Promise<{ ok: true; path: string; mtime: number; sha1: string }
      | { ok: false; reason: "cancelled" | "conflict-unresolved" | "rejected" | "too-large" | "busy"; message: string }>;
  setDirty(state: boolean | "unknown"): void;   // initial "unknown"
  openFile?(path: string, claimId?: string): void;   // optional; absent on older runtime
  context: PluginContext;
}
```

- `snapshot()`: `GET /api/file/digest` → `GET /api/file/raw` (`no-store`) → digest again. Accept when digests match and `sha1(bytes)` matches. Retry 3×, then reject. Size > `maxBytes` → `too-large` before content fetch. Mtime-only change tolerated.
- `save()` → `POST /api/file/write-binary` (below). First overwrite per instance shows `firstOverwriteNotice` dialog.
- `save(bytes, {target:"sibling", ext})`: create NEW `<stem><ext>` next to tab file. Never overwrite → no `firstOverwriteNotice`. `ext` must be in claim `siblingExtensions`. 409 (every name taken) → `reason: "conflict-unresolved"`. See change: extend-craft-web-to-all-apps (D6).
- `openFile(path, claimId?)`: open workspace file (cwd-relative, as save result returns it) in new tab. `claimId` selects one of this plugin's file-handler modes. Used by "Create and open". Optional: hidden when absent. See change: extend-craft-web-to-all-apps (D6).
- `setDirty("unknown")` = dirty for every guard. Initial state. Never evictable.
- Call `setDirty(false|true)` as soon as document loads. Unset `"unknown"` pins instance (never evicted).
- Keep-alive: `MAX_LIVE_HANDLERS = 3` per page. LRU eviction of instances with state `false` only. Dirty/unknown never evicted; no evictable → save-or-discard dialog.
- **Caveat:** eviction trusts `setDirty(false)`. Handler reporting clean while holding edits loses them. Plugin is trusted code.
- Guards on every core discard when state `true`/`"unknown"`: mode switch, last-tab close, refresh, conflict Reload, plugin disable overlay, `beforeunload`.

### `POST /api/file/write-binary`

- Body: raw `application/octet-stream`, `bodyLimit` 128 MiB (encapsulated parser).
- Query: `cwd`, `path`, `mode=overwrite|copy`, `expectSha1` (required for overwrite, absent → 400), `claim=<pluginId>/<claimId>`.
- Tier `control`; `networkGuard`.
- Order: query → claim (enabled edit claim, validator `enabled()`) → known cwd → target authz (`isWritableHandlerTarget`) → fail-closed validator check → size cap → validator (before lock) → realpath lock: hash check → tmp+rename | copy.
- `200 {success:true, data:{path, mtime, sha1}}`.
- `500 {success:false, error:"write failed"}` on I/O failure. Generic. No paths in body.
- `409 {success:false, error, sha1?, mtime?}` content conflict; no `sha1`/`mtime` when file gone.
- `400` bad query / missing `expectSha1`. `403` unknown cwd, escape, ext mismatch, claim disabled, mode not edit. `413` size. `422` validator rejected. `503` validator pool overflow or validator not loaded (restart pending).
- Overwrite: requested AND realpath ext must be in `claim.extensions`.
- Copy: `<stem>.<copySuffix>.<ext>`, then `-2`…`-99` via `wx`. Never overwrites.
- Mode preserved on overwrite; copy takes source mode (or `0644` masked by umask if source gone).

### Sibling copy (`mode=copy&siblingExt`)

See change: extend-craft-web-to-all-apps (D6).

- Query: `POST /api/file/write-binary?mode=copy&siblingExt=<.ext>&cwd=…&path=…&claim=<pluginId>/<claimId>`.
- No `expectSha1`. No content-hash check.
- `<.ext>` must be in claim `siblingExtensions` → else `403`.
- `mode=overwrite` + `siblingExt` → `400`.
- Tab file must resolve inside cwd under a claimed extension.
- Target: first free `<stem><.ext>`, then `<stem>-<n><.ext>`, n ≤ 99. Created via `wx`. Never overwrites.
- No free name → `409`.
- Same authz, lock, size and validator order as overwrite. Validator receives `<.ext>` (`validate(bytes, ext)`).
- Size cap: claim `maxBytes`.

### Validators (`ctx.registerFileValidator`)

- `registerFileValidator({ claimId, module, enabled? })`. `claimId` must name own edit claim else throws.
- `module`: relative, no `..`, realpath-confined to plugin package. Exports `validate(bytes, ext) → {ok} | {ok:false, reason}`.
- Pool: `worker_threads`, 2 workers, FIFO queue 8, overflow → 503. Hard `terminate()` at 5 s → 422. Bytes transferred.
- Validator can only reject. Throw / timeout / `ok:false` → 422.
- `enabled()` false → 403 (main thread, live, no restart).
- Claim with `validator: true` and no loaded validator → 503 (fail closed). Validator missing = registration absent or plugin server entry not loaded (`getPluginStatusStore().getStatus(id)?.loaded` false). Restart-effective.
- Worker `resourceLimits`: old gen 256 MiB, young gen 64 MiB.
- Lock key = realpath for both `/api/file/write` and `write-binary`.

See change: add-editor-pane-file-handlers.

## Static app mounts (`ctx.serveApp`, `ctx.dataDir`)

Serves a static site at `/apps/<appId>/`. Trusted plugins only (bundled, or `auth.capabilityRoutePlugins`). Untrusted call mounts nothing, logs once.

```ts
ctx.serveApp({
  appId: "craft-wordcraft",            // ^[a-z0-9-]+$, unique
  dir: path.join(ctx.dataDir, "wordcraft-web/current"),
  csp: (request) => policy(request),    // string or fn of request; required
  crossOriginFrame: true,               // ACAO * (no credentials) + CORP cross-origin
});
```

- `dir` must realpath inside plugin package root or `ctx.dataDir`, else throw. May be absent → 503 until it exists.
- Realpath resolved per request: symlink swap (`current`) needs no re-registration.
- Extensions: `.html .js .mjs .css .svg .png .jpg .jpeg .gif .webp .ico .woff .woff2 .wasm`.
- `extraTypes?: Record<string,string>`: extra exts beyond allowlist.
  - Key: `^\.[a-z0-9][a-z0-9-]{0,15}$`, lower-case, not already allowlisted.
  - Value: `EXTRA_TYPE_VALUES` only: `text/plain; charset=utf-8` | `application/octet-stream`.
  - Inert types only. No executable/renderable types.
  - Same CSP, containment, `nosniff`, CORS headers as allowlisted exts.
  - Bad key or other type → throw at mount. Nothing mounted.
  - Source: `packages/dashboard-plugin-runtime/src/server/app-mount.ts`.
  - Consumer: craft-web PhotoCraft profile `extraAssetTypes` (`.txt`, `.part-aa`). Boot loader fetches `app/parts.txt` + split wasm part.
  - See change: extend-craft-web-to-all-apps.
- `.gz` sibling served when client accepts gzip: `Content-Encoding: gzip`, `Vary: Accept-Encoding`. Global compressor bypassed for mount.
- `GET /apps/<appId>` → 308 to trailing slash. Falls back to `index.html`.
- `csp` sent enforced on every response. Function evaluated per response; throw → 500.
- `ctx.dataDir` = `~/.pi/dashboard/plugin-data/<pluginId>/`, mode `0700`, created on first access.
- Mounts restart-effective: disable does not unmount until restart.
- See change: add-plugin-capability-routes (D5).

## Shared contracts live in non-plugin packages

Rule: contract used by host + plugin, or plugin + plugin → non-plugin package. Never plugin → plugin or core → plugin import. Gate: `npm run check:plugin-boundary` (`scripts/check-plugin-boundary.mjs`). Flows/subagents identity gate: `npm run check:flows-boundary`.

| Contract | Home |
|---|---|
| Protocol-shaped types / pure helpers | `packages/shared/src/dashboard-plugin/<name>.ts` |
| Subagent types + helpers (`SubagentState`, `readLiveTail`, `countSteps`, `readSubagentDetails`, `setSubagentState`, `applyLiveBlockPiece`) | `shared/dashboard-plugin/subagent-types.ts` |
| MCP verb-tier table | `packages/shared/src/mcp/verb-tiers.generated.ts` (`{name, tier}[]`). Emitted by mcp-server codegen. chat-gateway reads it. |
| MCP config logic (`McpClientConfigService`, `MCP_CLIENT_CONFIG_SERVICE_KEY = "mcp-client.config"`, config IO/writer/layers/effective view) | `packages/mcp-core` = `@blackbelt-technology/pi-dashboard-mcp-core` |

- Domain library with filesystem/process I/O → own core library (`mcp-core`), not `shared`.
- Provider plugin MAY re-export. `mcp-client-plugin/core` = deprecated re-export of `mcp-core` for one minor.
- Core needing MCP config (server Radius MCP) imports `mcp-core` directly. Works with mcp-client plugin disabled. No new refusal code.
- mcp-server + apple-tools import `mcp-core` directly. Drop `mcp-client-plugin` dep.
- Plugin reaches another plugin's running service only via `consume` + `dependsOn`. No new `ServerPluginContext` member for this.
- Soft consumer (no `dependsOn`): hard dep breaks load when provider disabled. Pattern:
  - Provider: `ctx.provide?.(<key>, value)`.
  - Consumer: `ctx.consumeAll<T>(<key>)` → `{ provider, value }[]`. Use entry only when `provider === <expected plugin id>`.
  - Look up at first request after start, memoise per process. Missing provider → degrade, no load failure.
  - Enable/disable of provider takes effect after restart.
  - Per-request variant: `ctx.consume<T>(<key>)` inside handler (`google` routes → `browser.dedicated`).
  - Reference: `packages/gmail-plugin/src/server/google-link.ts` (`consumeAll("google.connect")`), `packages/google-plugin/src/server/index.ts` (`provide` + lazy `consume`).
  - See [`google-plugin.md`](google-plugin.md#service-googleconnect). See change: add-google-connect (D1).
- `mcp-core` in release set + `BUNDLED_WORKSPACE_PKGS` (`packages/electron/scripts/bundle-server.mjs`).
- Once published, contract stays. Deprecate, never withdraw.
- Client CSS scan comes from generated tracked `packages/client/src/generated/plugin-sources.css`. No hand-written plugin `@source`.

See change: decouple-plugins-from-core.

## Manifest `eventTypes` + owned-event group rows

Manifest field `eventTypes?: string[]` = event types plugin owns. Exact name or `prefix_*` (one trailing `*`).

- subagents-plugin: `subagent_*`. flows-plugin: `flow_*`. Replaces core's hard-coded `flow_` prefix.
- Generated registry carries `{id, displayName, eventTypes}` for EVERY bundled plugin, enabled or not. Owner lookup `getEventTypeOwners()` (`packages/client/src/lib/plugins/event-type-owners.ts`) reads this, never `getClaims`. Disabled plugin keeps ownership.
- Runtime-delivered plugin: `eventTypes` come from the listing. Shell applies pure `regroupOwnedEvents(state, owners)` to every loaded session.

Reducer (pure) default branch, per session:

| Event type | Result |
|---|---|
| Owned, no enabled slice consumed it | ONE group row per type. Placed at first event. `count` updated in place. |
| Unowned | Plain `rawEvent` row (as before). |

- Group row = `role: "rawEvent"`, `toolName` = event type, id `owned-<type>`, field `ownedGroup: {ownerId, count, payloads}`.
- Reuses `rawEvent` role → every chat-view look-ahead already skips it. No `chat-view` change.
- `payloads` capped to last 50 (`OWNED_GROUP_PAYLOAD_CAP`). Oldest dropped. `count` kept.
- `flow_*` traffic, once dropped, now bounded.

### Manifest `eventGroups`

Field `eventGroups?: {id, label, pattern, default}[]`. Ships custom event groups from plugin manifest.

- `id`: kebab `^[a-z0-9][a-z0-9-]{0,63}$`. `other` + core ids rejected.
- `pattern`: ≤256 chars, must compile. Bad group skipped + warn naming plugin + group. Plugin still loads.
- ≤16 groups per plugin. `label` cut to 80 chars.
- Merged only for plugins whose server entry ran. Untrusted pi-package → nothing merged, nothing written.
- Impl: `mergePluginGroups` in `packages/shared/src/custom-event-groups-store.ts`; wired in `packages/server/src/server.ts`.
- Order: `priority`, then plugin id. First declaration wins + one warn on duplicate.
- Appended after user groups. Recorded in `seenShippedIds`. Never re-added.
- Restart-to-apply.
- Core ships only `memory`, `search`, `goals`.
- Boot window: gateway listens before merge. Early events may get core / `other` group. Accepted.

**Ownership = reducer input. Availability = NOT.** Availability (enabled, loaded, not refused) arrives late + changes. Reducer never reads it. Replay before `/api/health` answers must not collapse an enabled plugin forever.

- Render-time store: `pluginAvailability` (`packages/client/src/lib/plugins/plugin-availability.ts`, hook `usePluginAvailability`). Fed by `usePluginEnabledSet` from `/api/health.plugins[]`, `plugins_changed`, runtime listing.
- `ChatView` `rawEvent` branch: `ownedGroup` row ignores `showDebugTools`. Renders by availability:
  - owner available, or no status read yet → nothing.
  - owner unavailable → `OwnedEventGroupCard`: one collapsed row "N `<type>` events — `<displayName>` plugin unavailable". Payloads on expand.
- Status change re-renders. Never re-reduces.
- Plain `rawEvent` row keeps its `showDebugTools` gate.

## Manifest declaration seams (phase 7)

Plugin declares. Core reads every plugin's rows the same way. Rows name own prefix only.

- `routeTiers: [{method, path, tier}]`. `path` under `/api/plugins/<own id>/` only. Core row wins. Undeclared plugin route → `operate`. Registered by `loadServerEntries` before routes mount (`packages/dashboard-plugin-runtime/src/server/loader.ts`). Cleared on disable / failed activation. Impl `packages/shared/src/route-tiers.ts` `registerPluginRouteTiers`.
- `mcpDenylist: [{pattern, reason}]`. Own prefix. Non-empty `reason` required. Impl `packages/shared/src/plugin-mcp-denylist.ts`.
- `mcpTools: [{name, description, method, path, annotations}]`. Own prefix. `name` snake_case, unique, not a core tool name. Tier from own `routeTiers`, else `operate`. Read by `readWorkspaceDeclarations` (`packages/dashboard-plugin-runtime/src/server/workspace-declarations.ts`). MCP generator reads workspace manifests only → output independent of loaded plugins.
- `cardSections: [{id, label, slot}]`. Shell adds id to toggleable set, settings, legend. Claims in `slot` gated by visibility. Hidden in built-in focus profile (`setDeclaredCardSectionIds`, `packages/shared/src/card-sections.ts`). Hooks: `useDeclaredCardSections`; render: `PluginCardSectionSlot`. Stored values for absent id kept.
- `toolCallCategories: [{id, label, default}]`. Core ids refused. `toolCalls` = core keys + open keyspace. Stored value never pruned; absent key → declared `default`. Claim `displayCategory` must be core or own-declared. Hook `useDeclaredToolCallCategories`; resolver `resolveToolCallPref` (`packages/shared/src/display-prefs.ts`).
- Automation contribution `automation.action.<source>`: optional `summarize(payload)` → string. Computed server-side per `/list`, returned as `actionSummary`. Board: `actionSummary` → `N actions` (fan-out) → kind. Throw → `undefined` + one warn per source (`packages/automation-plugin/src/server/action-registry.ts`).

## Bridge seams (`packages/shared/src/dashboard-plugin/bridge-seams.ts`)

- `registerAskUserArgAlias(from, to = "allowOther")`. Flows bridge registers `allowCustom`. No flows bridge → `allowCustom` ignored.
- `DELEGATION_GUIDANCE_CHANNEL` = `dashboard:delegation-guidance`. Subagents bridge emits probe `{ guidelines: [] }` before `Agent` run. Roles bridge answers with bullet. Subagents bridge appends deduped bullets to `Agent` guidelines. Roles source names no tool.

## Bus-client plugin handler set

- Bus-client keeps no plugin id list. Server reports `plugin_action` handler ids in `sessions_snapshot.pluginActionHandlers`. Later registration → `plugin_action_handlers` frame.
- `plugin(id)` outside reported set → throws `NoPluginHandlerError`.
- Before set arrives: gateway `plugin_action_error` → `onPluginError` callback; later calls for that id throw.
- Impl `packages/bus-client/src/client.ts`. `KNOWN_PLUGIN_HANDLERS` removed.

## Session event reducer slices + tool-row finalizers

Plugin owns state in `SessionState` → declares reducer slice + finalizers. Shell reducer in `packages/client` calls them. Core does not import plugin.

Plugin client entry exports (declarative, no import side effect):

| Export | Shape |
|---|---|
| `sessionEventReducer` | `SessionEventReducerSlice`: `{ eventTypes, reduce(state, event, {isLive}) }`. Pure. Same state ref when event changes nothing. |
| `toolRowFinalizers` | `ToolRowFinalizer[]`: `{ toolName, onToolExecution?, onSessionEvent? }`. Each returns new state or `undefined` to decline. |

- Types `SessionEventReducerSlice`, `ToolRowFinalizer` public (`public.ts`). Registration fns `registerSessionEventReducer` / `registerToolRowFinalizer` are `./host` only. Source: `packages/dashboard-plugin-runtime/src/session-event-reducers.ts`.
- Vite plugin carries them into generated registry. Runtime loader reads them from entry module. Shell registers on plugin's behalf. Tests build the same registry.
- Reference: `packages/subagents-plugin/src/client/{sessionEventReducer,toolRowFinalizer,resultPending}.ts`, re-exported by `index.tsx`.

**Enabled-set gate.** Slices + finalizers filtered by same enabled set as claims (`setSessionReducerEnabledSet` mirrors `SlotRegistry.setEnabledSet`).

- Disabled plugin: slice does not run. Its events fall to default branch as owned events → group row.
- Enable-set change applies to LATER events. Already-reduced state never replayed.
- Exception (D13): runtime plugin registers `sessionEventReducer` / `toolRowFinalizers` late (`runtime-plugins-registered`, detail `reducerIds`) → App drops persisted replay entry, resets, `lastSeq: 0` for every subscribed session. See [`runtime-plugin-clients.md`](runtime-plugin-clients.md) "Late reducer registration".

**Reducer order.** Default branch asks `findSessionEventReducer(eventType)` first. Slice found → `slice.reduce`. Else owned group fold. Tool events ask `findToolRowFinalizer(toolName)`.

`ToolRowFinalizerOpts`: `isLive`, `reduce` (re-enter shell reducer with synthesized event, e.g. `tool_execution_end`), `prior` (`tool_execution_update` only: state BEFORE shell row-half reopen; lets finalizer tell reopened row from running one).

**Heal guards (contract, spec `session-end-orphan-heal`).** Finalizer:
- finalizes only `running` rows.
- never overwrites a real terminal row.
- on synthesized `healedBy` event never changes a subagent already `completed`/`failed`.
- records heal provenance on subagent. Reopens only when terminal state came from the `session_ended` heal.
- keeps dual index (`agentId` + `agentSessionId` share one object) + non-regression rules.

**Generic heals stay in core** (`packages/client/src/lib/chat/event-reducer.ts`):
- server-synthesized `tool_execution_end` heal.
- row half of live-tick reopen (`reopenSessionEndedRow`).
- neutral settle heal (`neutralSettleAgentRow`).
- `turn_settled` keep on late tick.
- Reducer first asks registered finalizer. None registered, or it declines → neutral heal runs. Plugin disabled → orphan Agent row still stops spinning. Synthesized `subagent_failed` folds into group row.
- Server `open-tool-calls.ts` unchanged.
- `tool-summary.ts` collapsed summaries/icons: core keeps generic fallback only. `Agent`, `get_subagent_result`, `steer_subagent` summaries/icons now come from plugin `tool-renderer` claim fields (see below). Plugin absent → generic summary + wrench icon, `generic` category.
- `toolCallPrefKey(name, claimCategory?)`: no `Agent` branch. Plugin absent → `toolCalls.agent=false` no longer hides `Agent` rows.

`SessionState.subagents` stays a core field. Writers: only the plugin's slice + finalizers. `useSessionSubagents` signature unchanged.

### Custom entry projectors

Plugin owns shape of its custom entry body → exports `customEntryProjectors: CustomEntryProjector[]` (`{ customType, project(content) }`; pure, sync). Type public; `registerCustomEntryProjector` host-only. Registry carries export; shell registers per plugin. Enabled-set filtered.

- Reducer applies `project(raw)` BEFORE extract + truncate on both custom arms (`message_end` custom, `custom_entry`). Live == replay.
- Why: truncation keeps tail; head (status/result) lost; plugin card cannot parse. Projector shrinks payload first.
- Throw → raw content, one `console.warn` per (plugin, customType).
- Projector-only plugin counts toward `reducerIds` (late runtime load → re-fold).
- Example: subagents `subagents:run` → keep scalar `id,agentId,run,cwd,status`, `result` ≤ 4000 chars.
- From `details` keep only typed scalars: `subagentType`,`description`,`modelName`,`tokens` (strings ≤ 256 chars); `turnCount`,`durationMs` (finite numbers). Drop rest (timeline). Wrong-typed values omitted. See change: add-designed-subagent-cards.
- Added host API 2.9.0. See change: externalize-flows-and-subagents (D14).

### Plugin-scoped slots, service-prefix emits, background-run marker (host API 3.0.0)

Host API 3.0.0 = MAJOR. See change: decouple-automation-plugin-core-hooks.

- Core slot `automation-action-editor` removed. Recorded name in `host-api-surface.json`.
- Plugins with `hostApi: ^2.x` refused.
- Bundled `flows`, `kb`, `subagents`, `skill-search-settings` plugins declare `^3.0.0`.

**Plugin-scoped slot ids** — form `plugin:<owner>:<slot>`. Both segments `[a-z][a-z0-9-]*`.

- Types: `packages/shared/src/dashboard-plugin/slot-types.ts`.
  - `CoreSlotId`, `PluginSlotId`, `SlotId = CoreSlotId | PluginSlotId`, `isPluginSlotId`.
  - `SLOT_DEFINITIONS` covers core ids only.
  - `SlotProps<PluginSlotId>` = `Record<string, unknown>`; owner consumer decides props; `pluginContext` not guaranteed; `plugin:automation:action-editor` consumer passes `{ payload, onChange, cwd }`.
- Owner plugin defines own props contract.
- Core mounts no consumer. Owner renders claims.
- Manifest validator (`packages/dashboard-plugin-runtime/src/manifest-validator.ts`) accepts any well-formed scoped id.
- Example: `plugin:automation:action-editor`. Claims carry `config.actionId`. Consumer: `AutomationActionEditorSlot` in `packages/dashboard-plugin-runtime/src/slot-consumers.tsx`.

**Service-prefix emits** — manifest field `consumesServicePrefix`.

- Type: string. Dotted namespace ending `.`. ≤128 chars.
- Plugin declaring it gets whole manifest `emits` of loaded providers of accepted `<prefix><provider>[.…]` service entries.
- Subset rule unchanged: some action contribution with `buildEvent` fn + non-empty `emits` ⊆ provider manifest `emits`. Key source segment must equal recorded provider.
- Automation declares `"automation.action."`.
- Server seam: `computeEmitAllowlist(pluginId, { manifestEmits, servicePrefix, serviceEntries })` in `packages/server/src/plugin-event-seam.ts`. Wired in `packages/server/src/server.ts`.
- No plugin id hardcoded in core.

**Background-run marker** — session field `backgroundRun?: { visibility?: "hidden" | "shown" }` on `DashboardSession` and `SessionMeta`.

- Spawning plugin files it in its `pluginRef`.
- `filterSessions` (`packages/client/src/lib/session/session-grouping.ts`) hides session when `backgroundRun` set and visibility ≠ `"shown"`, unless show-hidden.
- `kind` now plain `string`. Plugin-defined. Opaque to core.
- Legacy `.meta.json` (`kind` + `automationRun.visibility`, no `backgroundRun`) normalised in `sessionFromMeta` (`packages/server/src/session/session-scanner.ts`). Derives `backgroundRun` only when `kind` AND `automationRun` both present; `kind` alone stays visible. No migration.
- Rollback = revert. Old files still readable.

**Boundary allowlist** — `scripts/plugin-boundary-allowlist.json`: 8 automation `fix` rows removed.

### `tool-renderer` claim fields

Replace hard-coded per-tool logic in `ToolCallStep.tsx`.

| Field | Meaning |
|---|---|
| `expandWhileRunning?: boolean` | Tool row starts EXPANDED while status `running`. Card = live progress surface. Absent = false. |
| `resultPending?: string` | Name of exported SYNC predicate `(toolDetails, session) => boolean`. `session` = `ToolContext.session`. True = result never reached this browser → shell shows neutral "recovered" badge. |
| `summary?: string` | Name of exported SYNC `(args) => string` from entry module. Resolved like `predicate` / `resultPending`. Throw → generic summary + one warn naming plugin id + tool. Missing export → build + load fail. |
| `icon?: string` | MDI path string. Rejected on non-`tool-renderer` claims. |
| `displayCategory?: "read" \| "bash" \| "edit" \| "agent" \| "generic"` | Selects `toolCalls.<category>` pref key. Rejected on non-`tool-renderer` claims. |
| `expandWhenComplete?: string` | Name of exported SYNC predicate `(toolDetails, session) => boolean`. Tool-renderer claims only. True = COMPLETE row opens expanded: on mount / burst reopen, on each running→complete transition, on real end clearing `healedBy`. Skipped once user toggles row (header click only; claim-stop expand is not a toggle). Throw / non-boolean → false + one warn (`warnClaimOnce`). Absent = unchanged. See change: add-agent-control-renderer (D3). |

- Example (`packages/subagents-plugin/package.json`): claim `{toolName: "Agent", expandWhileRunning: true, resultPending: "isAgentResultNotReceived"}`. Predicate exported from client entry (own module, no lazy chunk).
- Slot props gain `startedAt?: number`: row start, epoch ms; absent when unknown. See change: add-agent-control-renderer (D4).
- `ToolRendererContext` gains optional `send`.
- `tool-renderer` lookup re-runs on claims-version bump (one-shot per lookup). Late runtime claim renders.
- No claim for `Agent` → `GenericToolRenderer`.

See change: decouple-plugins-from-core.

## Consumer: agent-teams (`packages/agent-teams-plugin`)

Seams used (`RuntimeHost` in `src/server/runtime.ts`). Change: `add-agent-teams-core`.

- Request lane: `registerPiRequestHandler(type, h, {hubLocalOnly:true})` for `agent-teams/call|hello|busy|idle|ack` (`src/server/lane.ts`). Optional seam: absent → team tools disabled, warn once.
- Caller identity: `meta.sessionId` only (`ops.resolveCaller`). Payload never names identity.
- Mail: `emitEventToSession(sessionId, "agent-teams:mail", payload)` → bridge `pi.events` → `pi.sendMessage` (custom, not user role).
- Close notice: `emitEventToSession(sessionId, "agent-teams:team_closed", payload)`.
- Spawn: `spawnSession({cwd, name, pluginRef, scope, lifecycle, spawnToken})` (`src/server/driver.ts`).
  - `pluginRef`: `{"agent-teams": {teamId, member, role}, principalOwner?}`.
  - `scope`: `tools`, `skills` + `noSkills`, `extensionConfig`, `appendSystemPrompt`, `noContextFiles`, `noMcp`.
  - `lifecycle`: `{recover:false, finalizeOnSocketClose:false}`.
  - No `initialPrompt`: host queues per cwd, not per identity.
- Bind: `onSessionResolved(sessionId, ref)` → member `spawning` → bound. Requires `pluginRef` key `agent-teams`.
- Unbind: `onSessionEnded(sessionId)` → membership update.
- Teardown: `shutdownSession(sessionId)` (`driver.ts`, `TeamDelete` path).
- Also read: `abortSession`, `abortSpawnedRun`, `getPluginConfig`, `dataDir`, `sessionManager`, `onShutdown`.
- Optional: `getPiResources` for skill allowlist resolve. Absent → spawn refused `skill_resolution_unavailable`.
- Manifest `priority` 100 → passes `spawnSession` gate (`priority <= 100`).
- UI seams (`add-agent-teams-ui`):
  - `setRouteVisibility(canViewTeam)`: owner filter on list, snapshot, POST routes (`src/server/index.ts`, `access.ts`). Registration throw ⇒ plugin refuses start.
  - `identity.isEnforced()`, `identity.principalOf(req)`: owner rule input (`access.ts`). `ctx.fastify` scope `/api/plugins/agent-teams` (`routes.ts`).
  - `broadcastToSubscribers({type:"plugin_event", pluginId, sessionId, event})`: content-free `agent-teams:changed` to lead session (`ui-bridge.ts`).
  - `assignSessionRef(sessionId, {"agent-teams-lead": {teamId}}, {persist:true})`: lead stamp, diff-only (`ui-bridge.ts`).
  - Routes tier `control` (`packages/shared/src/route-tiers.ts:451-452`).
  - See change: add-agent-teams-ui.

Seams for later changes (inert by default), `src/server/extension-points.ts`:

- `registerSpawnContributor`: adds tools/skills/promptFiles/env/cwd at spawn.
- `registerOpGate(op, gate)`: pre-op block with feedback; budget `opGateBudgetMs`.
- `registerDispatchEligibility`: gates auto-dispatch per member.
- `setRouteVisibility`: gates REST route visibility; timeout `ROUTE_VISIBILITY_TIMEOUT_MS`. Used by `add-agent-teams-ui`.
- `MemberDriver` mode registry (`modes.ts`, `driver.ts`): session mode only in core.
- `TrustedSpawnOptions` (`cwd`, `committer`): in-process server caller only. Not reachable from lane.

Caveats:

- Host does not authenticate lane payload. Handler authorizes by `meta.sessionId`.
- Non-local origin → `origin_denied` (`hubLocalOnly`).

## Trust boundary

"Private" means NOT observable and NOT forgeable — NOT authenticated.

- Wire `pluginId` claimed by the requesting code. Not verified against the socket.
- Any code in any of the user's pi sessions can call any plugin's handler.
- Handlers MUST treat every request as coming from "some session of this user"
  and authorize on the payload. Gmail lease authorizes by account level, e.g.
- Passive or other extensions can neither observe nor forge replies: a reply
  resolves a Promise held only by the caller.
- Malicious in-process pi extension OUT OF SCOPE. It shares the process and the
  user's filesystem, can read any `~/.pi` file, and can impersonate a plugin id.
- No encryption at rest. Plaintext 0600, same as `auth.json`.

## Fixture gate

`PI_DASHBOARD_FIXTURE_PLUGINS=1` gates plugins declared `fixture: true`.

- Server and bridge entries load only under the flag. Without it, a fixture
  bridge would auto-register into `~/.pi/agent/settings.json` and inject fixture
  tools into every pi session.
- Same flag keeps fixture CLIENTS in a production client build
  (`fixturePolicy: "included"`).
- Docker test harness sets it at build and runtime. Nothing else does.
- `packages/demo-plugin` is the worked example: `demo/echo` handler, fake login
  flow via `ctx.oauth.startFlow`, credential persisted via `ctx.credentials`,
  `demo_echo` bridge tool on the lane.
