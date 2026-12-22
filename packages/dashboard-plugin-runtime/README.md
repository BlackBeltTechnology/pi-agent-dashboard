# @blackbelt-technology/dashboard-plugin-runtime

Plugin loader, slot registry, slot consumers, plugin context API, and Vite plugin for pi-dashboard.

## Import paths

| Path | Contents |
|------|----------|
| `@blackbelt-technology/dashboard-plugin-runtime` | Slot consumers, registry types, barrel |
| `@blackbelt-technology/dashboard-plugin-runtime/context` | DEPRECATED alias (one minor): import hooks (`usePluginConfig`, `useAllSessions`, etc.) from the root, shell-only names from `./host` |
| `@blackbelt-technology/dashboard-plugin-runtime/server` | Loader, `ServerPluginContext`, config validator |
| `@blackbelt-technology/dashboard-plugin-runtime/vite-plugin` | `viteDashboardPluginsPlugin` |

### Secure-context helpers

`randomUuid()` and `copyText(text)` (barrel export) work on plain-http LAN origins, where `crypto.randomUUID` and `navigator.clipboard` are undefined. Plugins MUST use them instead of the bare APIs (enforced by a scan test). First carried by runtime version 0.9.1 (the release after 0.9.0); a plugin adopting them must raise its runtime floor to that release. See change: audit-plugin-bundles-non-secure-context.

**Plugins MUST only import from these public paths.** Importing from `packages/client/`, `packages/server/`, or any other internal package is banned and will fail the lint suite.

## Minimum manifest

Add a `pi-dashboard-plugin` field to your package's `package.json`:

```json
{
  "name": "@blackbelt-technology/my-feature-plugin",
  "pi-dashboard-plugin": {
    "id": "my-feature",
    "displayName": "My Feature",
    "priority": 100,
    "client": "./dist/client/index.js",
    "server": "./dist/server/index.js",
    "claims": [
      { "slot": "session-card-badge", "component": "MyFeatureBadge" }
    ]
  }
}
```

Fields:
- `id` — globally unique kebab-case id.
- `priority` — sort order for multi-contribution slots. Lower = rendered first. Default 1000; first-party = 100.
- `client` — path to the built client entry (exporting React components by name).
- `server` — optional path to the server entry (exports `default function registerPlugin(ctx: ServerPluginContext)`).
- `bridge` — optional path to a pi-extension/bridge entry (auto-registered into `~/.pi/agent/settings.json` under `dashboard-<id>`).
- `configSchema` — optional relative path to a JSON Schema 7 file for plugin config validation.
- `claims` — array of slot claims.

## Slot claims

Each claim targets one slot:

```json
{ "slot": "session-card-badge", "component": "MyBadge" }
{ "slot": "tool-renderer", "toolName": "MyTool", "component": "MyToolRenderer" }
{ "slot": "command-route", "command": "/myfeature", "component": "MyFeatureView" }
{ "slot": "anchored-popover", "trigger": "my-trigger-button", "component": "MyPopover" }
{ "slot": "settings-section", "component": "MySettings", "tab": "general" }
```

### `settings-section` placement

Every `settings-section` claim has its own page, `/settings/plugins/<id>`, beneath host-owned
chrome. An optional `placement` decides **where the host shows it**. Core never names a plugin:

```json
{ "slot": "settings-section", "component": "BuiltInRolesSettings",
  "placement": { "kind": "embed", "page": "default-model", "title": "Roles", "order": 20 } }
```

| `kind` | Fields | Where it shows |
|--------|--------|----------------|
| `addons` (default, also when omitted) | none | its page, listed A-Z in the **Add-on settings** rail group |
| `rail` | `group`, `label`, `description?`, `order?` | its page, listed in a rail group (allowlist: `models`, `resources`) |
| `embed` | `page`, `title`, `order?` | a section titled `title` on a built-in page (allowlist: `default-model`, `library`); `/settings/plugins/<id>` redirects there |

- `rail` and `embed` are honoured only for a **first-party** plugin (`firstParty` on `GET /api/plugins`) and an allowlisted target; anything else is treated as `addons`.
- `embed`: the host adds a "<displayName> add-on" switch under the page's **Advanced** section and a settings-search hit for `title`. Edits inside the section join the Save Bar. Sections on one page sort by `order` (default 1000), then plugin id.
- Invalid placement (non-object, unknown `kind`, missing/blank field, label/title over 40 chars or holding a Unicode Cc/Cf character, non-finite `order`) is **dropped with one warning**, never fatal. `placement` on another slot is dropped silently.
- A `nav` hint without `placement` is read as `{ kind: "rail", ...nav }` (below).

`tab` is **inert**: accepted for backwards compatibility (any string, no
warning), read by nothing. It does not pick a Settings page.

See change: settings-plugin-page-placement-seam.

### `settings-section` nav hint

Older form of `placement` kind `rail` (still accepted, read as `rail`). A claim may ask the host to PROMOTE the plugin's page into a settings nav group:

```json
{
  "slot": "settings-section",
  "component": "BuiltInRolesSettings",
  "nav": { "group": "models", "label": "Model roles", "description": "Pick which model answers each @role.", "order": 1000 }
}
```

| Field | Rule |
|-------|------|
| `group` | required, non-empty after trim. `models` and `resources` are honoured; unknown values are accepted and ignored (forward-compat). |
| `label` | required, non-empty, ≤ 40 chars after NFKC + trim. Rail label + page title. |
| `description` | optional, ≤ 200 chars. Page lede. Blank → dropped alone. |
| `order` | optional finite number, default 1000. Sort key inside the group (independent of manifest `priority`). |

- Placement only: the URL stays `/settings/plugins/<id>`; no capability is granted.
- Invalid hint (non-object, missing/blank field, over-length, any Unicode Cc/Cf character, non-finite `order`) → **dropped with one warning** naming plugin id, claim index, field. Never fatal: the plugin loads normally. `nav` on any other slot is dropped silently.
- Honoured only for a **first-party** plugin — npm package in the `@blackbelt-technology/` scope (`firstParty` on `GET /api/plugins` rows; not `priority`).
- A label colliding with any built-in settings page or group label (English + every shipped locale, NFKC + case-fold) is ignored; between promoted plugins, the lower (`order`, id) wins.
- A promoted page gets a compact host chrome (label title, description lede, "Provided by the <X> plugin" + toggle, pill only when unhealthy, metadata behind a disclosure). A disabled promoted plugin stays listed in its group, marked "off".
- Strings render as plain text, never markup.

See change: promote-model-roles-settings.

### `searchEntries` (Settings search)

Optional top-level manifest field (beside `bridge`) that makes a plugin's settings findable from the Settings search box:

```json
"searchEntries": [
  { "label": "Share the parent conversation", "configKey": "inheritContext", "keywords": ["inherit"] }
]
```

- Limits: ≤ 50 entries; `label` 1–80 chars (required); ≤ 10 `keywords`, each 1–40 chars; `configKey` matches `[A-Za-z0-9_.-]{1,100}`.
- Invalid entry / keyword / key → **dropped with a warning** naming the plugin id. Never fatal: the plugin loads normally.
- Only loaded, enabled plugins contribute. Labels and keywords render as plain text.
- Picking an entry opens the plugin's settings page and scrolls to the field whose root carries `data-config-key` equal (exact string) to `configKey`. Set it with the optional `configKey` prop on `NumberField` / `ToggleField` / `SelectField` / `TextField` / `TextAreaField`. No key or no matching field → page top.

See change: settings-hotfix.

## Client-side PluginContext API

Plugin client components receive props from the slot consumer. Hooks are available via the nearest `PluginContextProvider`:

```ts
import {
  usePluginConfig,
  useAllSessions,
  useSessionState,
  usePluginLogger,
  usePluginSend,
  usePluginRouter,
} from "@blackbelt-technology/dashboard-plugin-runtime";

function MyBadge({ session }) {
  const config = usePluginConfig<{ enabled: boolean }>();
  const logger = usePluginLogger(); // logs as [plugin:my-feature]
  const send = usePluginSend();
  // ...
}
```

`usePluginConfig<T>()` is reactive — it re-renders when `POST /api/config/plugins/<id>` succeeds and the server broadcasts `plugin_config_update`.

**You MUST call these hooks from within a slot contribution component** (i.e. inside a `CurrentPluginLayer`). Calling them from outside throws a descriptive error.

**All of these hooks follow the rules of hooks.** Call them unconditionally at the top level of a component or custom hook. `useSessionPluginState` and `useSessionInteractiveRequests` hold a real subscription, so a conditional call breaks React's hook order. Subscribe to the state you render: a shell re-render no longer refreshes a plugin component whose inputs did not change. See change: reduce-client-per-event-cost.

A `shouldRender` predicate that reads `getSessionEvents(session.id)` needs no nudge: the session gates re-evaluate it when that session's events change.

### Slot-claims invalidation store

A plugin whose `shouldRender` gate depends on a signal that resolves AFTER first render (e.g. a boot-time installed check) calls `bumpSlotClaimsVersion()` once the signal lands. Every mounted gate wrapper — including cards of idle/ended sessions that never broadcast `session_updated` again — re-invokes `shouldRender` synchronously. Global signals only; no per-session payload rides a bump. See change: add-blackhole-session-pipeline.

```ts
import { bumpSlotClaimsVersion } from "@blackbelt-technology/dashboard-plugin-runtime";
```

## Server-side ServerPluginContext API

Your server entry must export a default `registerPlugin` function:

```ts
// packages/my-feature-plugin/server/index.ts
import type { ServerPluginContext } from "@blackbelt-technology/dashboard-plugin-runtime/server";

export default async function registerPlugin(ctx: ServerPluginContext): Promise<void> {
  ctx.fastify.get("/api/my-feature/status", async () => {
    return { ok: true };
  });

  ctx.logger.info("my-feature plugin loaded");
}
```

Available on `ctx`:
- `fastify` — Fastify instance for REST routes.
- `sessionManager` / `eventStore` — read-only dashboard state.
- `broadcastToSubscribers(msg)` — send a WebSocket message to all subscribed browsers.
- `registerPiHandler(type, handler)` / `registerBrowserHandler(type, handler)` — hook into WebSocket message flows.
- `getPluginConfig<T>()` — read this plugin's config from `~/.pi/dashboard/config.json#plugins.<id>.*`.
- `updatePluginConfig<T>(partial)` — validate, merge, persist, and broadcast `plugin_config_update`.
- `isPiExtensionInstalled?(name)` — boolean-only installed-check against pi's package registry (union of global+local scopes, ~30s cached). Optional: absent on older hosts / injected test contexts — the plugin owns a fallback. A scan failure REJECTS (never resolves `false`), so a `false` is authoritative. See change: add-blackhole-session-pipeline.
- `logger` — namespaced logger (`[plugin:<id>]`).

## Bridge auto-register

If your manifest declares `bridge`, the dashboard auto-registers it in `~/.pi/agent/settings.json` under `dashboardPluginBridges["dashboard-<id>"]` on server startup. The dashboard removes the entry when the plugin is disabled.

The `dashboard-` key prefix is reserved. User-owned extension entries in `packages[]` are never touched.

## Plugin config persistence

Plugin settings live at `~/.pi/dashboard/config.json#plugins.<id>.*`.

```json
{
  "plugins": {
    "my-feature": { "enabled": true, "pollInterval": 30 }
  }
}
```

If your manifest declares `configSchema`, the loader:
- Applies schema `default` values on read.
- Validates writes before persisting (rejects with `ValidationError` on schema violation).

## Failure isolation rules

- A plugin throwing during manifest validation, server-side load, or client-side render does NOT crash the dashboard.
- Failures are reflected in `/api/health.plugins[]` as `{ loaded: false, error: "..." }`.
- Slot consumer error boundaries catch React render errors per-claim (not per-slot), so one plugin crashing does not suppress siblings.

## Demo plugin

`packages/demo-plugin/` is a private fixture package that exercises the runtime end-to-end. It is **excluded from production builds** (manifest declares `fixture: true`). Do not use it as a template for real plugins.

## Spawn-env contributors (experimental)

Trusted plugins (`priority <= 100`, same gate as `spawnSession`) may call
`ctx.registerSpawnEnvContributor(fn, opts?)` on the server context. `fn({ mechanism })`
synchronously returns env vars added to every dashboard-spawned pi session
(`headless`, `tmux`, `wt`, `wsl-tmux`). The host never overrides an inherited variable,
rejects reserved names (`PATH`, `HOME`, `NODE_*`, `LD_*`, `DYLD_*`, `PI_DASHBOARD_*`,
`ELECTRON_*`, `CONTEXT_MODE_BRIDGE_*`), skips throwing contributors, and skips a plugin while
it is disabled. `opts.supersede = { marker, names }` lets the host delete listed names (only
those declared) before applying contributions. Policy, not a sandbox. See
`packages/context-mode-settings-plugin` for the reference user.
