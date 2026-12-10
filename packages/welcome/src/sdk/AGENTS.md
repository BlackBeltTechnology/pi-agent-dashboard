# DOX — packages/welcome/src/sdk

Home SDK: everything a marker home page needs inside the sandboxed frame. Imports only the shared protocol (`pi-dashboard-shared/home-bridge.js`) — structured to split into its own package later. Barrel: `index.ts`. One row per file.

| File | Purpose |
|------|---------|
| `DashLink.tsx` | `<DashLink to>` → anchor; click cancels default and sends `navigate {to}` (parent allowlists routes). See change: add-welcome-tutorial. |
| `Pop.tsx` | `<Pop trigger>` declarative popover via Popover API (`popovertarget`, `popover=auto`) + labelled close button; no script, works opaque-origin. See change: add-welcome-tutorial. |
| `Shot.tsx` | `<Shot id alt>`; `shotPaths(id,lang,mode)` = `shots/{lang}/{light|dark}/{id}.webp` then `en` fallback (ids validated with `validateHomeAssetPath`); blob-URL `<img>` via `useAssetUrl`, labelled placeholder when missing (`data-shot-state`). See change: add-welcome-tutorial. |
| `Specimen.tsx` | `<Specimen of fixture>`: registry type (`SpecimenDef`, `defineSpecimen`, `registerSpecimens`) + lazy slot + error boundary; unknown id/fixture → labelled placeholder. Real specimens land with tasks 5.2/5.3. See change: add-welcome-tutorial. `SpecimenRenderProps` (fixture + live mode/themeName/lang) handed to renderers; `RegisteredSpecimen.exclusive`. |
| `__tests__/client.test.ts` | Handshake, state, verbs, asset round trip (cache, failure not cached, unknown id, timeout), dispose, singleton. See change: add-welcome-tutorial. |
| `__tests__/components.test.tsx` | Hooks (theme/lang/status, vars on `:root`), `DashLink`, `Pop`, `Shot` (variant by mode, en fallback, placeholder, invalid id, blob revoke), `Specimen`, storage shim. See change: add-welcome-tutorial. |
| `__tests__/protocol.test.ts` | Every frame envelope accepted by the REAL shared `parseHomeFrameMessage`; `parseHomeParentMessage` accept/reject cases. See change: add-welcome-tutorial. |
| `__tests__/test-harness.ts` | `installHarness()`: active client over an in-memory transport (`emit`, `answerAsset`, `sent`). Test helper, not a test. See change: add-welcome-tutorial. |
| `client.ts` | `createHomeClient({transport,initialLang,assetTimeoutMs})`: `ready` handshake (`start`), stores latest theme/lang/status (`getState`/`subscribe`), verbs (`navigate spawn openDialog applyRolePreset refreshShots`), `fetchAsset(path)` request-id round trip (cached on success, 20s timeout → `failed`). Singleton: `setHomeClient`/`getHomeClient` + bare verb fns `spawn`, `navigate`, … See change: add-welcome-tutorial. `refreshShots(opts?: {reset})` sends `refreshShots` (+ `payload:{reset:true}`). |
| `hooks.ts` | `useHomeState`, `useDashboardTheme` (applies vars on `:root`, returns `{mode,name}`; default dark/base), `useDashboardLang`, `useDashboardStatus`, `useAssetUrl(paths)` (first available path → blob URL, revoked on change/unmount). See change: add-welcome-tutorial. |
| `index.ts` | Public barrel of the SDK. See change: add-welcome-tutorial. Also exports `SpecimenRenderProps`. |
| `labels.tsx` | `SdkLabels` (shotMissing, specimenPlaceholder, popClose) context with English defaults; app supplies translated ones via `SdkLabelsProvider`. See change: add-welcome-tutorial. |
| `mock-bridge.ts` | Dev-only mock parent for `?mock=1`: `createMockTransport` (answers `ready` with theme/lang/status, `asset` with generated SVG or `not-found` for `?missing=`), `MOCK_THEMES`, `mockStatus` (four sample `models` so the roles presets resolve in `?mock=1`; `plugins` keyed by real plugin ids `goal` on / `flows` off), `mockOptionsFromSearch`, `isMockRequested`. Imported by `main.tsx` only under `import.meta.env.DEV`. See change: add-welcome-tutorial. |
| `protocol.ts` | Frame side of bridge v1: `frameEnvelope(msg)` (frame→parent builder) and `parseHomeParentMessage(data)` (validates theme/lang/status/assetResult; theme vars reduced to `--*` string values). Types/validators for the other direction come from shared. See change: add-welcome-tutorial. |
| `storage.ts` | `createMemoryStorage()` + `installStorageShim(win)`: replaces a `localStorage`/`sessionStorage` that throws (opaque origin) with in-memory storage. See change: add-welcome-tutorial. |
| `theme.ts` | `applyThemeVars(theme, root)`: sets `--*` props, `data-theme`, `color-scheme`; returns undo fn. See change: add-welcome-tutorial. |
| `transport.ts` | `HomeTransport {send, subscribe}`; `createWindowTransport()` = `window.parent.postMessage(env,'*')`, accepts only `event.source===window.parent` + valid parent message. See change: add-welcome-tutorial. |
