# Plugin Manifest Schema

Canonical schema. Mirrors `dashboard-plugin-loader/spec.md` Requirement 1 in the dashboard repo.

## Location

The manifest field lives **at the top level of `package.json`** (NOT nested under `pi`, NOT in a sibling `dashboard-plugin.json`).

```jsonc
{
  "name": "@scope/my-plugin",
  "version": "0.1.0",
  "pi-dashboard-plugin": { /* manifest here */ }
}
```

## TypeScript shape

```ts
interface PluginManifest {
  id: string;                    // kebab-case, globally unique
  displayName: string;
  priority?: number;             // default 1000; first-party uses 100; lower = earlier
  requiredApi: string;           // semver range, e.g. "^0.x"
  hostApi?: string;              // host API range, e.g. "^3.0.0" (`^MAJOR.MINOR[.PATCH]` or exact); the scaffold writes it
  client?: string;               // path to the client SOURCE entry (package-relative; build-time)
  clientBundle?: string;         // path to a PREBUILT ES entry for runtime delivery, in a dedicated dir (e.g. "./dist/client/index.js"); augment mode writes it
  clientStyles?: string;         // prebuilt CSS inside the clientBundle dir (e.g. "./dist/client/client.css"); only when the project has styles
  server?: string;               // optional path to server entry (package-relative)
  bridge?: string;               // optional path to pi-extension entry (package-relative)
  configSchema?: string;         // optional path to JSON Schema 7 file (package-relative)
  fixture?: boolean;             // if true, excluded from production builds
  requires?: PluginRequirements; // environment the plugin needs; probed by the host (see "Requirements and supported platforms")
  platforms?: ("darwin" | "linux" | "win32")[]; // OSes the plugin supports; omitted = all (host API 2.13.0+)
  consumesServicePrefix?: string; // service namespace ending in "." whose providers widen THIS plugin's `emits` allowlist (host API 3.0.0+)
  claims: PluginClaim[];
}

interface PluginRequirements {
  piExtensions?: string[];                    // pi extension packages
  piExtensionVersions?: Record<string, string>; // name → semver range
  binaries?: string[];                        // resolved on PATH
  services?: string[];                        // closed registry; "model-proxy" only
  paths?: string[];                           // absolute paths that must exist; may be one `${configKey}`
  platforms?: { darwin?: PlatformRequirements; linux?: PlatformRequirements; win32?: PlatformRequirements };
}                                             // PlatformRequirements = PluginRequirements without `platforms`

interface PluginClaim {
  slot: SlotId;                  // must match a known slot id
  component?: string;            // exported component name from client entry (for React slots)
  module?: string;               // package-relative "./…" client module exporting `component`; loaded LAZILY (see "Lazy claim modules")
  command?: string;              // for "command-route" slot
  trigger?: string;              // for "anchored-popover" slot
  toolName?: string;             // for "tool-renderer" slot
  path?: string;                 // for "shell-overlay-route"; wouter path pattern, must start with "/"; may end in "/*?"
  sessionParam?: string;         // for "shell-overlay-route"; URL param holding session id; default "sid"
  depth?: 1 | 2;                 // for "shell-overlay-route"; shell nav depth; 1 = detail, 2 = overlay-on-detail
  parentPath?: string;           // for "shell-overlay-route" depth 2; back target pattern; :params interpolated
  presentation?: "dialog" | "page" | "content"; // for "shell-overlay-route"; default "dialog"
  config?: Record<string, unknown>; // slot-specific config (e.g. { tab: "general" })
  predicate?: string;            // optional name of an exported predicate function
}
```

### Requirements and supported platforms (`requires`, `platforms`)

Host API 2.13.0 adds per-OS requirements and a supported-OS list. Both are optional and additive; a plugin that uses them sets `hostApi` to `^2.13.0` or newer.

```json
{
  "platforms": ["darwin", "linux"],
  "requires": {
    "binaries": ["git"],
    "platforms": {
      "darwin": { "binaries": ["pmset"], "paths": ["/etc/sudoers.d/pi-my-plugin"] },
      "linux": { "binaries": ["systemd-inhibit", "loginctl"] }
    }
  }
}
```

- **`requires.platforms.<os>`** — keys are `darwin`, `linux`, `win32` only. The probe checks the base lists plus the running OS's entry (union, de-duplicated by name). Other OSes' entries are never probed or reported, so Needs chips and the Needs-setup card show the running OS's items only.
- **Validation** — an unknown OS key, a nested `platforms` inside an OS entry, or a `piExtensionVersions` key whose range differs between the base and an OS entry is rejected (`ManifestValidationError`). Each OS entry gets the same checks as a base `requires`.
- **`platforms`** — non-empty, no duplicates. On a host OS not listed, the loader skips the server entry and claims, does not probe `requires`, and reports `unsupportedPlatform: true` (not a load error). The plugin page says "Not available on <OS>"; the Add-ons row is marked the same way.
- **Older hosts** ignore both fields and load the plugin on every OS; keep a plugin-side OS guard until `hostApi` pins 2.13.0.
- **Out of scope** — CPU architecture (arm64 vs x64). Items the host cannot express (a `sudo -n -l` rule source, a polkit check) stay in the plugin's own probe.

### Lazy claim modules (`module`)

Set `module` on a claim to keep its component (and all its dependencies) out of
the dashboard's cold-landing chunk. The generated registry then binds
`Component` to `lazyClaim(() => import("<module>"), "<component>")`: the module
is fetched the first time the claim renders (at most once per page); a pending
load renders the slot's fallback (nothing, or a skeleton for overlay routes and
content views); a failed load is contained to that claim by its error boundary.

```json
{ "slot": "settings-section", "component": "AcmeSettings", "module": "./src/client/AcmeSettings.tsx" }
```

Rules (registry generation FAILS otherwise, naming plugin/slot/component/module):

- the `module` file must exist and export `component` by name;
- the plugin's main client entry must NOT export `component` (named, re-exported or via `export *`) — a static path pins the module into the eager bundle. Do not import the module from anywhere eager either; a production build fails if it lands in the registry's chunk;
- `predicate`, `shouldRender` and `labelComponent` still resolve from the main client entry (they run before the claim renders);
- `module` must start with `./` and contain no `..` segment.

When to use it: surfaces opened on demand (settings pages, overlay routes,
content views, editor tabs, command routes) or any component ≳ 10 KB raw with
exclusive dependencies. Keep badges, chips, predicates, composer-inline claims
and hot sidebar sections eager — a suspense gap there is visible.

**Version floor:** `module` is additive, but a plugin that adopts it must drop
the component from its main entry, so it requires a dashboard that understands
`module`. An older dashboard ignores the key and fails the build on the missing
main-entry export (loud, not silent). Declare the dashboard version that ships
`lazy-plugin-claim-modules` in `engines`/peer metadata before adopting it.

### `shell-overlay-route` claim fields

Route-backed overlay claim. Component receives `{ params, onBack, session? }`.

`presentation` selects container. Optional. Default `"dialog"`.

- `"dialog"` — route-backed overlay. Desktop: `Dialog` over scrim over pinned background underlay. Mobile: inside `MobileShell` detail panel at declared `depth`.
- `"page"` — full-viewport on desktop AND mobile, outside `MobileShell` detail panel. Opt-out. Use for width-hungry surfaces (boards, wide tables).
- `"content"` — shell content area beside the sidebar (OpenSpec-board placement); no scrim, no underlay, no `Esc` dismissal. Mobile: `MobileShell` detail panel at the DECLARED `depth`. `depth` REQUIRED (missing → FATAL). Use for embedded apps (`<EmbeddedApp>` from `@blackbelt-technology/dashboard-plugin-runtime/embedded-app`).

`path` may end in the literal optional wildcard `/*?` → one claim covers base + every sub-route; rest in `params["*"]` (`""` at base). Any other `*` (inner, or trailing `/*`) → FATAL. See change: add-plugin-app-host; recipe: `docs/plugin-apps.md`.

Unknown `presentation` value → FATAL `ManifestValidationError`. NOT warn-and-default. Typo like `"modal"` would silently restore the behaviour the author opted out of. Validator: `packages/dashboard-plugin-runtime/src/manifest-validator.ts`.

Container selection: the HOST decides. It reads the effective `presentation` via `useShellOverlayRoutePresentation` (`packages/dashboard-plugin-runtime/src/slot-consumers.tsx`) and lifts a `dialog` claim out of the content region into its route-backed overlay; `ShellOverlayRouteSlot` itself renders only the claim body plus a height wrapper. A hook returning a string avoids the `client-utils` → `dashboard-plugin-runtime` dependency cycle a component import would close.

Bundled-plugin gate (`packages/dashboard-plugin-runtime/src/__tests__/bundled-overlay-claims.test.ts`): explicit `depth` required; `depth: 2` requires `parentPath`; `parentPath` interpolable from claim path's own `:params`; claim nested under `/folder/:x` or `/session/:x` must NOT declare `depth: 1`. Third-party manifests: runtime degrades to `/` as safety net.

See change: add-route-backed-overlay-dialogs.

## Forward-compat contract

The skill enforces these at scaffold time so augmented external extensions load in the stock dashboard at runtime and resolve from a `node_modules/<pkg>/` layout:

1. The manifest field is **at the top level** of `package.json`.
2. All paths in the manifest (`client`, `clientBundle`, `clientStyles`, `server`, `bridge`, `configSchema`) are **package-relative**, do not begin with `/`, and do not contain `..` segments that escape the package root.
3. The manifest does **NOT reference workspace-only constructs** (no `workspace:*` deps, no monorepo-relative imports).
4. The package's `exports` field declares `./client`, `./server`, `./bridge` subpaths matching the manifest paths.
5. The manifest includes `requiredApi` (semver range string).
6. The manifest includes `hostApi` (`^<major>.<minor>.0` of `PLUGIN_HOST_API_VERSION`) and `package.json#keywords` includes `pi-dashboard-plugin`. Augmented (runtime-delivered) projects additionally carry `clientBundle` in a dedicated client dir with `server`/`bridge` entries outside it (see `build-integration.md`).

Enforced by `src/__tests__/forward-compat.test.ts` (items 1-6, both modes, and the `node_modules/@scope/foo/` layout).

## Example — minimal

```jsonc
{
  "name": "@acme/my-plugin",
  "version": "0.1.0",
  "exports": {
    "./client": "./src/client.tsx"
  },
  "dependencies": {
    "@blackbelt-technology/dashboard-plugin-runtime": "^0.4.6",
    "@blackbelt-technology/pi-dashboard-shared": "^0.4.6"
  },
  "pi-dashboard-plugin": {
    "id": "acme",
    "displayName": "Acme",
    "priority": 100,
    "requiredApi": "^0.x",
    "hostApi": "^3.0.0",
    "client": "./src/client.tsx",
    "claims": [
      { "slot": "session-card-badge", "component": "AcmeBadge" }
    ]
  }
}
```

## Example — full

```jsonc
{
  "name": "@acme/full-plugin",
  "version": "0.1.0",
  "exports": {
    "./client": "./src/client.tsx",
    "./server": "./src/server/index.ts",
    "./bridge": "./src/bridge/index.ts"
  },
  "dependencies": {
    "@blackbelt-technology/dashboard-plugin-runtime": "^0.4.6",
    "@blackbelt-technology/pi-dashboard-shared": "^0.4.6"
  },
  "pi-dashboard-plugin": {
    "id": "acme-full",
    "displayName": "Acme (full)",
    "priority": 100,
    "requiredApi": "^0.x",
    "client": "./src/client.tsx",
    "server": "./src/server/index.ts",
    "bridge": "./src/bridge/index.ts",
    "configSchema": "./configSchema.json",
    "claims": [
      { "slot": "sidebar-folder-section", "component": "AcmeFolderSection" },
      { "slot": "session-card-badge", "component": "AcmeBadge" },
      { "slot": "session-card-action-bar", "component": "AcmeActionBar" },
      { "slot": "content-view", "component": "AcmeBrowser" },
      { "slot": "content-header-sticky", "component": "AcmeHeader" },
      { "slot": "content-inline-footer", "component": "AcmeFooter" },
      { "slot": "anchored-popover", "trigger": "acme-popover", "component": "AcmePopover" },
      { "slot": "command-route", "command": "/acme", "component": "AcmeBrowser" },
      { "slot": "settings-section", "component": "AcmeSettings", "config": { "tab": "general" } },
      { "slot": "tool-renderer", "toolName": "AcmeRunTool", "component": "AcmeToolRenderer" }
    ]
  }
}
```

## `pi.services` — offering a managed-service template

A package MAY offer service templates in `package.json` under `pi.services`
(sibling of `pi.tools`; same package walk). An offer is **inert**: nothing is
pulled, fetched or started until the user adds it (`pi-dashboard service add
<id>` → review → confirm). A newer template surfaces as `updateAvailable` with
a diff; it is never applied silently. Validated strictly by
`parseServiceOffers` (`@blackbelt-technology/pi-dashboard-shared/services/offers.js`):

- `schemaVersion: 1` required; unknown keys rejected and named.
- `mode`: `managed` (with `drivers` ⊆ `oci:docker`, `oci:podman`, `native`),
  `external`, or `attached` **without** `lifecycle` (commands are user-authored only).
- OCI images MUST be digest-pinned (`@sha256:`); ports are
  `{ container, protocol? }` and always publish on `127.0.0.1`; `volumes` are
  NAMED volumes only, named `<id>-…` (volumes are runtime-global). No `binds`,
  `privileged`, host network, or `hostIp`; the image may not start with `-`.
- Native recipes: `runner` ∈ `uvx | npx`, `package` = `<name>@<exact version>`,
  `args` literal except `${port.<name>}` placeholders.
- `health` is required (`http` | `tcp` | `ws-first-message` | `oci-healthcheck`).
- `secrets`: `generate: { bytes }` or user-entered; a `ref`, if any, must be the
  offer's own slot `store:<id>/<name>` (no `env:`, `keychain:`, or another
  service's secret); names may not differ only by case. Values reach the container as `:ro` files under
  `/run/secrets/<name>`; under OCI, `env` names a var that holds that PATH. Under
  `native` / `attached` the same `env` var receives the VALUE (child env only), so
  a definition listing both kinds of driver should read the secret from
  `/run/secrets/<name>` only when it runs in a container.
- Discovery walks the same package scopes as `pi.tools`:
  `node_modules/@blackbelt-technology/*` and monorepo `packages/*`.

```json
{
  "name": "@blackbelt-technology/pi-docling-skill",
  "version": "1.0.0",
  "pi": {
    "services": [
      {
        "schemaVersion": 1,
        "id": "docling",
        "mode": "managed",
        "description": "docling-serve document conversion",
        "drivers": ["oci:podman", "oci:docker", "native"],
        "oci": {
          "image": "ghcr.io/docling-project/docling-serve@sha256:0000000000000000000000000000000000000000000000000000000000000000",
          "ports": { "http": { "container": 5001, "protocol": "http" } },
          "volumes": { "docling-cache": "/opt/app-root/src/.cache" }
        },
        "native": {
          "runner": "uvx",
          "package": "docling-serve@1.36.0",
          "args": ["--host", "127.0.0.1", "--port", "${port.http}"],
          "ports": { "http": { "protocol": "http" } }
        },
        "health": { "kind": "http", "endpoint": "http", "path": "/health" },
        "secrets": { "apikey": { "generate": { "bytes": 32 } } },
        "startTimeoutSec": 120,
        "idleStopMinutes": 15
      }
    ]
  }
}
```

Skill pattern: `pi-dashboard service ensure docling --json` always exits 0;
branch on `state === "healthy"` (use `endpoints.http`), otherwise follow the
skill's standalone fallback. `pi-dashboard service exec docling -- <cmd>` holds
a lease for the command's lifetime and passes secrets as `SVC_DOCLING_<NAME>`.
