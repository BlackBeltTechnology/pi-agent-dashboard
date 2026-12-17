# Plugin Context API (client SDK)

The "SDK" the skill installs is the public exports of:

- `@blackbelt-technology/dashboard-plugin-runtime` (client surface, hooks, slot registry, plugin context provider)
- `@blackbelt-technology/pi-dashboard-shared` (manifest types, slot ids, slot props, payload schemas)

There is no separate `pi-dashboard-sdk` package. Both packages are added as `dependencies`.

## Hooks (from the public root `@blackbelt-technology/dashboard-plugin-runtime`; the `/context` subpath is a deprecated alias)

### `usePluginConfig<T>(): T`

Reactive read of `plugins.<id>.*` from `~/.pi/dashboard/config.json`. The config is validated against the manifest's `configSchema` on read; defaults from the schema fill missing keys. Re-renders subscribers on every successful write to the same plugin's config.

```tsx
import { usePluginConfig } from "@blackbelt-technology/dashboard-plugin-runtime";

interface MyConfig { greeting: string; count: number }

export function MyComponent() {
  const config = usePluginConfig<MyConfig>();
  return <div>{config.greeting} ({config.count})</div>;
}
```

### `usePluginSend(): PluginSendFunction`

Returns a `send` function for dispatching browser-protocol messages. Use `plugin_config_write` to persist config changes:

```tsx
import { usePluginSend } from "@blackbelt-technology/dashboard-plugin-runtime";

export function MyForm() {
  const send = usePluginSend();
  return (
    <button onClick={() => send({ type: "plugin_config_write", id: "my-plugin", config: { greeting: "hi" } })}>
      Save
    </button>
  );
}
```

### `useSessionState(sessionId): SessionState | undefined`

Read-only reactive access to a session's state.

### `useAllSessions(): DashboardSession[]`

Read-only reactive access to the full session list.

### `useDockSurface(): (input: DockSurfaceInput) => DockSurfaceEnd`

Shows ONE row above the collapsed composer dock of the session named by `input.sessionId`
(an explicit id from the session list — never inferred from the selected session). Returns the
function that ends the row. Needs host API `^3.1.0` (`hostApi` in the manifest).

- Input: `sessionId`, `key` (`[A-Za-z0-9:._-]{1,64}`, scoped to your plugin; the same key
  replaces your row in place), `title`, optional `detail`, `icon` (MDI path data, e.g. from
  `@mdi/js`), one `action: { label, onActivate }`, `onDismiss`, `ttlMs`.
- Plain text only, capped at 80 / 120 / 24 chars (title / detail / action label) with `…`; an
  invalid icon falls back to a generic icon; throwing callbacks are caught.
- One row per plugin per session; a new key within 30 s of the last one is refused.
- A user close calls `onDismiss` once and mutes your plugin for that session for 10 minutes.
- `ttlMs` is clamped to 5 000–60 000, counts only visible time, and is ignored while the user's
  "Auto-hide surfaced rows" setting is off.
- Rows show only on a live, collapsed dock that already has content; a surface never creates a
  dock. Without host support (tests) the call is a no-op.

```tsx
const surface = useDockSurface();
useEffect(
  () => surface({ sessionId, key: `run-${runId}`, title: "Review finished", action: { label: "View", onActivate: open } }),
  [surface, sessionId, runId],
);
```

## Plugin router (`pluginRouter`)

```ts
pluginRouter.open(viewId: string, params?: Record<string, unknown>): void;
pluginRouter.close(): void;
```

Use `pluginRouter.open("my-content-view", { foo: "bar" })` to navigate to a `content-view` claim's route.

## What you must not do

- Do not import from `@blackbelt-technology/pi-dashboard-web/...` internal paths (`App.tsx`, internal hooks, internal components). The plugin context is the contract; everything else is private and may change without warning.
- Do not import from another plugin's package. Plugins communicate via the pi event bus only (see archived design "Decisions" §3 — Plugin-to-plugin communication).
- Do not write directly to `~/.pi/dashboard/config.json` from the client. Use `usePluginSend()` with `plugin_config_write`.

## Server-side equivalent

If your plugin has a `server` entry, see [`server-context-api.md`](./server-context-api.md) for the `ServerPluginContext` surface.

## Late-arriving gate signals

A `shouldRender` gate backed by a signal that resolves after first render (boot-time installed check) must nudge mounted gate wrappers when the signal lands:

```ts
import { bumpSlotClaimsVersion } from "@blackbelt-technology/dashboard-plugin-runtime";
```

Every gate wrapper re-invokes `shouldRender` synchronously — including idle sessions that never broadcast again. Global signals only; no per-session payload rides a bump. See change: add-blackhole-session-pipeline.
