# DOX — packages/client/src/lib/environment

Files in this directory. One row per source file. UX/behaviour hint only — NOT a trust boundary (never gates auth, credentials, pairing, local proof, consent). See change: add-client-environment-detection.

| File | Purpose |
|------|---------|
| `detect-shell.ts` | `detectShell()` / `detectShellIn(win)` → `{ shell: electron \| pwa \| browser, pwaMode? }`. Electron = `window.piDashboard` defined; pwa = display mode (precedence `window-controls-overlay` > `standalone` > `minimal-ui`) or `navigator.standalone` (`ios-standalone`); no UA; guarded `matchMedia`; no window ⇒ `browser`. Preload-less Electron windows ⇒ `browser`. |
| `locality.ts` | Pure `resolveLocality({health, apiBase, pageOrigin, electronLocal})` → `{serverLocality: same-host \| other-host \| unknown, localityBasis: server-peer \| electron-owned \| origin \| none}`. Health `clientLocality` wins; `electron-owned` / API-base loopback hostname (`origin`) only on `200` without the field; pending/failed ⇒ `unknown`. Also `isLoopbackHostname`, `normaliseOrigin`. |
| `locality-store.ts` | Module store of the current server's `/api/health` locality read (`useSyncExternalStore`). One verdict for the current origin; origin change ⇒ pending + re-read; `noteConnected()` (App, each WS connect) re-reads keeping the last verdict; a newer read supersedes an in-flight one (`seq`); only `200` counts; present-but-malformed field ⇒ `failed`; `LOCALITY_READ_TIMEOUT_MS` (10 s) deadline ⇒ `failed`; failures never cached. `__resetLocalityStoreForTests`. |
| `useClientEnvironment.ts` | `useClientEnvironment()` = `detectShell()` + `resolveLocality` keyed on `useApiBase()` (`""` ⇒ page origin). Consumers: `ServerSelector` chip glyph + "Local" label. Also passed to `PluginContextProvider` (App) → plugin `useClientEnvironment` (host API 3.3.0). See change: add-electron-local-agent-browser. |
| `__tests__/detect-shell.test.ts` | E1 decision table (electron / each display mode / precedence / ios-standalone / browser), E2 no matchMedia / no window. |
| `__tests__/locality.budget.test.ts` | Budget lane: `normaliseOrigin` linear on 50k trailing slashes (CodeQL js/polynomial-redos). |
| `__tests__/locality.test.ts` | E9 evidence order (server verdict beats Electron origin; old-server origin fallback by API-base hostname; pending/failed unknown). |
| `__tests__/useClientEnvironment.test.tsx` | F1 unknown→same-host, F2 reconnect retries a failed read, F3 every connect re-reads / failure clears, F3b connect supersedes an in-flight read, F3c stalled read times out then re-reads, X3 non-200 / malformed field ⇒ unknown, F4 server switch resets (A→B→A re-reads), F5 shared in-flight read, X1 non-200/unparsable unknown, X2 stalled read unknown. |
