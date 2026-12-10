# DOX — packages/client/src/components/setup

First-run setup flow (start page + `/setup`). State is DERIVED live; only skips + last step persist per device (`setup-memory.ts`, localStorage `pi-dashboard.setup.v1`; no server key). See change: settings-fixes-r2 (D18). See change: redesign-settings-ux-and-onboarding (design A5, tasks 17.1-17.6).

| File | Purpose |
|------|---------|
| `FolderStep.tsx` | Project folder: "Choose folder…"/"Change…" opens `PinDirectoryDialog` (picker only), `Add folder` = `env.pinFolder(path, piTrust)` (App's `pin_directory`, no access grant), `TrustFolderSwitch` off by default (`setup-trust-ext`), "Not now", "No setup script…" line. |
| `ModelStep.tsx` | Default model: `ModelSelector` over the connected providers' models; the user picks (no recommended model). Writes config `defaultModel` (same key as Default model & roles). |
| `PhoneStep.tsx` | Pair your phone (optional, never counted): renders `GatewayPairQR` (the Devices view; `httpsOnly` + no LAN panel for From anywhere); paired = a device id not present at open (poll `listPairedDevices`); tunnel off → notice + "Pair later"; "Waiting for the restart…" until `useLanReady`. |
| `ProviderStep.tsx` | Connect a model: six cards + Other provider. Key: `probeProvider` (`POST /api/providers/test`) THEN `saveTestedCredential` (`PUT /api/provider-auth/api-key`); 401 → "This key was rejected (401)…", other → "Couldn't reach <p>." + Retry (15 s abort). Stored-but-unloaded → "Not tested" + Test. OAuth + Other open `ProviderAuthSection addOnly` (the Providers Add provider dialog). |
| `ReadyStep.tsx` | Ready: rows ticked only when verified; fix buttons (Connect/Test, Choose, Add folder, Pair); "Start your first session" → `env.startSession(cwd)`. |
| `SetupFlow.tsx` | Container (remembers provider skip / Pair later / lastStep via setup-memory; opens at `openingStep`; done clears skip): step machine, Back/Skip for now/Continue/Restart now, Welcome Continue writes `presetToPartial` only when it differs (From anywhere without sign-in keeps `tunnel.enabled` off + sign-in notice; bindHost change → "Restart now" via `POST /api/restart`). Takes `state` from the owner. |
| `SetupIndicator.tsx` | `role="progressbar"` "Setup progress", one segment per step (done green, current accent, skipped amber), "Get started k of 3 · <step>" + "Saved. You can close this page and come back." |
| `setup-api.ts` | `fetchSetupConfig`, `putSetupConfig`, `fetchStoredProviders`, `probeProvider`, `saveTestedCredential`, `TEST_TIMEOUT_MS` (15 s). `fetchStoredProviders` also lists package providers with `storedCredential`. See change: package-registered-provider-loading. |
| `setup-env-store.ts` | Module store App publishes (`publishSetupEnv`): pinned, workspace folder count, `firstFolder`, `pinFolder`, `startSession`. `useSetupEnv`, `hasProjectFolder`. |
| `setup-memory.ts` | Per-device store `pi-dashboard.setup.v1` `{dismissed,providerSkipped,phoneSkipped,lastStep}`: `readSetupMemory`, `writeSetupMemory(patch)`, `clearSetupMemory`, `openingStep`. Never throws; throwing storage (read or write) → in-memory fallback, no further storage writes. See change: settings-fixes-r2. |
| `setup-model.ts` | Pure: `buildStepPlan`, `nextSetupStep`, `isSetupFinished`, `setupDoneCount`, `isStepDone`, `indicatorTitle`, `parseSetupStep`, `defaultModelResolves`, `COUNTED_STEPS`/`SETUP_TOTAL` (3). |
| `setup-providers.ts` | The six provider cards, probe base URL/api per key provider. |
| `setup-ui.ts` | Shared class recipes. |
| `useGetStarted.ts` | `{done,total,path,skipped}` (`skipped` = stored dismissal → "Run setup again") for the Settings rail / phone list; null when loading or finished. 2nd arg `catalogue` passes the panel catalogue through (rail pill never double-fetches). |
| `useLanReady.ts` | Polls `/api/pair/reachable-urls` for a non-loopback address that answers (after a bindHost restart). |
| `useSetupState.ts` | Live derived state: config, stored credentials, model catalogue, env → `done {provider,model,folder}`; provider counts only when stored AND its model list loads. `saveConfig`, `reload`. Optional `catalogue` (SharedCatalogue) reuses the owner's model list: no own `GET /api/models`, no refetch. See change: redesign-settings-ux-and-onboarding. |
| `useTunnelActive.ts` | `GET /api/tunnel-status` poll; From anywhere shows the pairing view only while active. |
| `WelcomeStep.tsx` | Welcome: `TRUST_PRESETS` cards (same copy as Overview), `SignInNotice` ("Set up sign-in first…" + button → `/settings/remote-access`). |
| `__tests__/setup-fixtures.tsx` | Fake server (fetch stub) + `setEnv` for the setup tests. |
| `__tests__/SetupFlow.test.tsx` | AE71-AE80, AE183, AE184, AE199, AE200, AE81 (client side). |
| `__tests__/setup-memory.test.ts` | E74, X12 store + `openingStep`. |
| `__tests__/setup-model.test.ts` | AE69, AE70, AE71 pure model. |
