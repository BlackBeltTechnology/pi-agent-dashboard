# DOX — packages/dictation-plugin

Dictate into the message composer (slot `composer-toolbar-action`). Audio stays in the browser; the server only
issues short-lived keys and keeps model files. Engines are replaceable: `docs/dictation.md` ("Add a speech engine").
All rows: See change: add-dictation-plugin.

| File | Purpose |
|---|---|
| `README.md` | Package overview for npm readers: engines, HTTPS, vendored WASM. |
| `configSchema.json` | `plugins.dictation.*`: engine, language, moreLanguages, fallback, shortcut, hints, contextHints, `engines.<id>.<key>`. |
| `scripts/fetch-tinyasr-models.mjs` | `<dir> <language>...`: downloads pinned models + voice detector for `TINYASR_MODELS` tests, SHA-256 checked, keeps good copies. Used by the nightly `budget` job. |
| `scripts/generate-tinyasr-manifest.mjs` | Writes `tinyasr-manifest.ts` (size, SHA-256, languages) from the commit in `PROVENANCE.json`; `--check`, `--cache <dir>`. Downloads ~1.3 GB. |
| `vitest.config.ts` | jsdom; `*.budget.test.*` only with `RUN_BUDGET_TESTS=1`. |
| `src/messages.ts` | English texts, `MessageKey`, `tr(t, key, vars)`. |
| `src/i18n.ts` | `catalog` zh-CN / hu, same keys as `en`; `<engine>.…` keys translate descriptor texts. |
| `src/shared/contract.ts` | Engine contract: `EngineDescriptor`, `EngineClient`, `EngineSession`, `EngineEvent`, `EngineServer`, `AssetCache`, `EngineError`, `PrepareError`, `assetsFor`. Host never branches on an engine id. |
| `src/shared/config.ts` | `parseDictationConfig(raw, defaultEngine)`, lenient; `NO_FALLBACK`. |
| `src/shared/hints.ts` | `usableHints` (≤100 terms, ≤64 chars, no control characters), `splitHints`. |
| `src/shared/languages.ts` | `supportedLanguage`, `engineLanguages` (main first; one only when engine cannot mix). |
| `src/shared/engines/index.ts` | Descriptor exports, `allAssets(descriptors)`. |
| `src/shared/engines/soniox.ts` | Soniox descriptor + `SonioxTicket`. |
| `src/shared/engines/tinyasr.ts` | tinyasr descriptor; assets per language from the manifest. |
| `src/shared/engines/tinyasr-manifest.ts` | Generated, never edit by hand. |
| `src/client/index.ts` | Client entry: only `catalog`; components load lazily (`module` in manifest). |
| `src/client/MicControl.tsx` | Mic button, `onKey` (Esc, shortcut), reasons when unavailable, screen-reader `Announcer`; portals strip into `aboveComposer`. |
| `src/client/LiveStrip.tsx` | `Strip` frame + `LiveStrip`: live text, notices, failure / cloud / offered choices. |
| `src/client/DictationSettings.tsx` | Settings page, driven by descriptors only; Save Bar source `plugin:dictation`; model download + "load on this device". |
| `src/client/useDictation.ts` | Hook for one composer: choice, `unavailable`, controller view, builds `DictationPlan` (fallback check ≤ 3 s). |
| `src/client/controller.ts` | `controller`: page-level dictations by `composerKey`; survives unmount, one microphone at a time; `stopWhenHidden`. |
| `src/client/dictation.ts` | `Dictation`: phases, buffer replay, retry, fallback, cloud question, 10 min limit. |
| `src/client/transcript.ts` | `Transcript` from engine events; `best` = longer text kept after an engine starts over. |
| `src/client/choice.ts` | Device override (`pi-dictation-device`), remembered config, `resolveChoice`, `whyUnavailable` (closed list). |
| `src/client/api.ts` | Plugin routes; shared engine-state store `useEngineStates` / `refreshStates`. |
| `src/client/files.ts` | `createAssetCache`: engine files in IndexedDB `pi-dictation`; size-checked, old files dropped. |
| `src/client/warm.ts` | `warm(url, load)`: once per page, puts worker / worklet script into HTTP cache for offline use. |
| `src/client/abortable.ts` | `abortable(signal, work)`: wait that ends with the signal. |
| `src/client/shortcut.ts` | `parseShortcut`, `matchesShortcut` (`code` too: Option+letter on macOS). |
| `src/client/language-name.ts` | `languageName(code)` via `Intl.DisplayNames`. |
| `src/client/capture/source.ts` | `AudioSource` contract (mono 16 kHz), `MicError`, `pickSource`. |
| `src/client/capture/browser-source.ts` | `browserSource` (`getUserMedia` + worklet), `AUDIO_SOURCES`; Electron → `blocked-by-app`. Releases device on abort from any state. |
| `src/client/capture/media-devices.ts` | Only file touching `navigator.mediaDevices` (allowlisted in `secure-context-scan.test.ts`). |
| `src/client/capture/capture-worklet.ts` | Audio thread: batches of 2048 samples to the page. |
| `src/client/capture/resampler.ts` | `createResampler(rate)`: streaming windowed sinc to 16 kHz. |
| `src/client/capture/recording.ts` | `Recording`: 16-bit in-memory buffer, `attach` replays from frame 1; `toInt16`. |
| `src/client/engines/index.ts` | `CLIENT_ENGINES`; must match `SERVER_ENGINES` (`registry.test.tsx`). |
| `src/client/engines/harness.ts` | `EngineHarness`: what each engine's fake offers the conformance suite. |
| `src/client/engines/soniox/client.ts` | `sonioxClient`: WebSocket, one reconnect with full replay, `bufferedAmount` pacing, 10 s stall = lost, 5 s finalize limit. |
| `src/client/engines/soniox/test-support/harness.ts` | `FakeSocket` + harness. |
| `src/client/engines/tinyasr/client.ts` | `createTinyasrClient`: worker life cycle (one model, one session at a time, 5 min idle end), `WorkerSession` queue. |
| `src/client/engines/tinyasr/protocol.ts` | Page ↔ worker messages, `AsrEvent`, `Word`. |
| `src/client/engines/tinyasr/tinyasr-worker.ts` | Worker entry; no requests, files come from the page. |
| `src/client/engines/tinyasr/wasm.ts` | `loadModel`: tinyasr C API over WebAssembly, `low_cpu`, beam 4. |
| `src/client/engines/tinyasr/test-support/harness.ts` | `FakeWorker` + harness. |
| `src/server/index.ts` | Server entry: wires engines, `AssetStore` (`ctx.dataDir/assets`), secrets, routes. |
| `src/server/routes.ts` | `/api/plugins/dictation/*`: status, prepare (20/min per user or address), assets, install, credential. Operate routes also need `hasOperateAuthority`. |
| `src/server/assets.ts` | `AssetStore`: hash-checked download, atomic rename, serves registered files only. |
| `src/server/secrets.ts` | Secret fields: credential store, else `field.env`. |
| `src/server/engines/index.ts` | `SERVER_ENGINES`; same order as `CLIENT_ENGINES`. |
| `src/server/engines/soniox.ts` | Mints single-use key (60 s, 660 s session); last failure shown in status. |
| `src/server/engines/tinyasr.ts` | Status = files installed. |
| `src/test-support/cleanup.ts` | Testing Library cleanup between tests. |
