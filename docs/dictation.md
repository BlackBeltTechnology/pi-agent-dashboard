# Dictation plugin (maintainer guide)

Built-in plugin `packages/dictation-plugin/` (`id: "dictation"`). Dictate into composer draft.

- Audio captured in browser. Never passes dashboard server.
- Recognised text inserted into draft on stop. Never sent automatically.
- Plugin off until engine ready.
- Microphone needs HTTPS or `localhost` (secure context).

Durable decisions D1 / D2 / D5 live in [`architecture.md`](architecture.md). See change: add-dictation-plugin.

## How it works

- Browser captures mono 16 kHz frames (`getUserMedia` + `AudioWorklet`, resampled). One controller per page keyed by `composerKey` (session id or `folder:<cwd>`). Only one composer captures at a time. Controller survives composer unmount/session switch; text waits for that composer. Page close/reload loses it.
- Recording starts before engine ready. Frames buffered in memory (never written to disk); replayed once engine opens, on retry, on fallback. Buffer dropped after insert, discard or cancel. 10 min limit per dictation; warning in last 30 s.
- Live partials/finals render in strip above composer. Draft changes once: `composer.insertAtCursor(text)` on stop. `finish()` `{ complete: false }` still inserts; strip says last words may be missing.
- Cancel = abort signal. No second teardown path.

| Engine | `processing` | Transport | Notes |
|---|---|---|---|
| `soniox` | `cloud` | Browser WebSocket to Soniox, single-use key from server `prepare` | Long-lived key stays on server (`ctx.credentials`, else env `SONIOX_API_KEY`). Key single-use, 60 s expiry, 660 s session cap. Retries once with fresh key + buffered audio. |
| `tinyasr` | `on-device` | Web Worker running vendored WASM | Single thread, `low_cpu`, `beam` 4; ~90 MiB; worker ends after 5 idle min. One language per dictation. Model files downloaded by server once, then kept in browser IndexedDB. |

Fallback (D5):

- No automatic switch by default (`fallback: "none"`).
- User picks optional fallback engine.
- On-device → cloud always asks first, every dictation. Cloud → on-device may run automatically and is shown.
- Only ready fallback used. Not ready or unsupported language → Retry / Insert / Discard.

## Routes

All under `/api/plugins/dictation/`. Tiers declared in `packages/dictation-plugin/package.json` `routeTiers`. Every response `Cache-Control: no-store`, except asset files (`private, max-age=31536000, immutable`). No route knows an engine by name. Logs carry engine + language + outcome + ms only: never key, text or hint word.

| Route | Tier | Extra check | Limit |
|---|---|---|---|
| `GET /status?language=` | `control` | none | 240/min |
| `POST /prepare` | `control` | none | 20/min per principal (`ctx.identity.principalOf`), else peer address |
| `GET /assets/:sha/:file` | `control` | registered descriptor asset only, by SHA-256 | 120/min |
| `POST /install` | `operate` | `ctx.identity.hasOperateAuthority` true; absent = 403 | 20/min |
| `PUT /credential` | `operate` | `ctx.identity.hasOperateAuthority` true; absent = 403 | 20/min |
| `DELETE /credential` | `operate` | `ctx.identity.hasOperateAuthority` true; absent = 403 | 20/min |

- `POST /install` returns `202`, downloads in background; client polls `/status`.
- `PUT /credential` tries key once via engine `prepare` so wrong key shows in settings.
- `POST /prepare` failures: `409` for `needs-key` / `store-locked`; `502` for other `EngineProblem`.

## Config keys

`plugins.dictation.*` (`configSchema.json`; parsed leniently by both halves in `src/shared/config.ts`).

| Key | Type | Default | Notes |
|---|---|---|---|
| `engine` | string | first registered engine | Server default for all devices |
| `language` | string | `""` = browser language | BCP-47 main language |
| `moreLanguages` | string[] | `[]` | Max 20; used only when engine `mixesLanguages` |
| `fallback` | string | `"none"` | `"none"` = no fallback |
| `shortcut` | string | `"Ctrl+M"` | Start/stop while composer focused |
| `hints` | string[] | `[]` | Max 100, each max 64 chars; cloud engine receives them |
| `contextHints` | boolean | `false` | Add folder name + git branch as hints |
| `engines.<id>.<key>` | string map | `{}` | Values of that engine's `select` / `text` fields. `secret` fields stored in `ctx.credentials`, not here |

Device override in browser: `pi-dictation-device` holds `{ engine?, language? }`. Server config unchanged.

## Storage

| Store | Key | Value |
|---|---|---|
| `localStorage` | `pi-dictation-device` | `{ engine?, language? }` device override |
| `localStorage` | `pi-dictation-config` | Last known plugin config; lets on-device engine start while server unreachable |
| IndexedDB `pi-dictation` (store `files`) | `sha256` | Descriptor asset (`EngineAsset`) bytes, size-checked on read |
| IndexedDB `pi-dictation` (store `files`) | `built:<url>` | Client-build WASM file only. One file per build; storing new one drops old one |

- Server verified descriptor asset hashes on install. Browser checks size only: page trusts dashboard server for its code; `crypto.subtle` missing on plain-http pages.
- Worker + worklet emitted under `/assets/`. Loaded through runtime `trustedWorkerUrl` seam -> Trusted Types policy `pi-worker-url`.
- Worker + worklet NOT in IndexedDB. `src/client/warm.ts` loads each once per page when a composer mounts; then served from HTTP cache (built assets immutable).
- Model files served at content-addressed `/api/plugins/dictation/assets/:sha/:file`; server downloads from pinned commit, checks size + SHA-256, renames atomically into `<plugin dataDir>/assets/`.

## Add a speech engine

Host never branches on engine id. Engine = descriptor + two halves + harness + one line in each list.

1. **Descriptor** — `packages/dictation-plugin/src/shared/engines/<id>.ts`. Export `EngineDescriptor` (`id`, `label`, `processing: "cloud" | "on-device"`, `languages` BCP-47, `mixesLanguages`, `acceptsHints`, `notes`, `settings`, optional `assets`). Add export in `src/shared/engines/index.ts`. Order there = settings order; first = default.
2. **Client half** — `src/client/engines/<id>/client.ts`. Export `EngineClient` (`id`, `open`, optional `readyOffline`, `preload`). Client code must live under `src/client/` (`scripts/check-client-sinks.mjs` scans only there).
3. **Conformance harness** — `src/client/engines/<id>/test-support/harness.ts`. Export `harness: EngineHarness` with fake transport (`EngineRemote`: `partial`, `final`, `replaceOnFinish`, `backlog`, `completeFinish`, `timeOutFinish`, `breakDown`, `received`, `held`). `conformance.test.ts` imports it automatically; do not edit that suite.
4. **Server half** — `src/server/engines/<id>.ts`. Export factory returning `EngineServer` (`id`, `status`, optional `prepare`). Host gives `EngineServerHost`: `secret(key)`, `assets(language)`, `fetch`, `now()`. Ticket is opaque JSON.
5. **Register both halves** — one line in `src/client/engines/index.ts` (`CLIENT_ENGINES`) and one in `src/server/engines/index.ts` (`SERVER_ENGINES`). Same order. `registry.test.tsx` fails when lists differ or client `id` != descriptor `id`.
6. **i18n** — add keys in `src/messages.ts` (`en`) and `src/i18n.ts` (`zh-CN`, `hu`): `<id>.note0`, `<id>.note1`, ... for each descriptor `notes` entry; `<id>.<field>.label` and optional `<id>.<field>.hint` for each setting field. Missing key falls back to descriptor English text.
7. **Tests** — `src/client/engines/__tests__/conformance.test.ts` covers every registered engine. `src/client/engines/__tests__/registry.test.tsx` checks list parity + settings/request wiring. Add engine-specific tests beside your client half (e.g. `src/client/engines/<id>/__tests__/`). Server tests in `src/server/engines/__tests__/`.

## Upgrade tinyasr WASM and models

Pinned commit lives in `vendor/tinyasr/PROVENANCE.json` (currently `c2e03f26442ab2e4b9e14c3919a85eede2f86d84`). WASM files `tinyasr.wasm` + `tinyasr-relaxed.wasm` (about 0.9 MB each) vendored with `LICENSE` + provenance.

Upgrade WASM and models together only. Never bump one alone.

1. Update `vendor/tinyasr/PROVENANCE.json`: `commit`, `files` bytes + SHA-256.
2. Replace `vendor/tinyasr/tinyasr.wasm` and `vendor/tinyasr/tinyasr-relaxed.wasm`; keep `LICENSE`.
3. Run `node packages/dictation-plugin/scripts/generate-tinyasr-manifest.mjs [--cache <dir>]`. Downloads ~1.3 GB from pinned commit; writes `src/shared/engines/tinyasr-manifest.ts` (file sizes, SHA-256, language -> model map).
4. Verify: `node packages/dictation-plugin/scripts/generate-tinyasr-manifest.mjs --check` exits 1 when manifest stale.
5. Commit WASM, provenance, manifest together.

Models are not shipped. Server downloads only after user confirms size in settings.

## Tests

### Unit / integration

- `npm test` runs vitest suite.
- Real tinyasr recognition needs `TINYASR_MODELS=<dir>`: folder holding gzipped model `.gz` files named in `TINYASR_LANGUAGES` plus `silero_vad.onnx.gz`.
- Fill folder: `node packages/dictation-plugin/scripts/fetch-tinyasr-models.mjs <dir> hu` (SHA-256 checked, ~40 MB). Nightly `budget` job does same, cached; `speed.budget.test.ts` never skips there.
- Tests needing it skip with visible reason when env unset or file missing: `src/client/engines/tinyasr/__tests__/wasm.test.ts`, `speed.budget.test.ts`.
- WASM provenance/hash + lib refusal tests run without models.
- E2E specs: `tests/e2e/dictation.spec.ts` (#F6, #F7, #F8 first half), `dictation-strip-stack.spec.ts` (#F1, #F2), `dictation-denied.spec.ts` (#F8 denied), `dictation-on-device.spec.ts` (#F5).

### E2E notes

- Microphone = Chromium fake device. Helper `tests/e2e/helpers/dictation.ts`:
  - `FAKE_MIC`: `--use-fake-device-for-media-stream --use-fake-ui-for-media-stream`.
  - `DENIED_MIC`: same first flag + `--use-fake-ui-for-media-stream=deny`.
- `fakeSoniox(page)` mocks `/api/plugins/dictation/status`, `/api/plugins/dictation/prepare`, and WebSocket `wss://stt-rt.soniox.com/**`; sets `pi-dictation-device` to `{ engine: "soniox", language: "en" }`.
- #F5 (`dictation-on-device.spec.ts`) needs harness enforcing strict CSP + Trusted Types:
  `PI_E2E_SEED=1 PI_DASHBOARD_CSP=enforce PI_DASHBOARD_TRUSTED_TYPES=enforce docker/test-up.sh -d --build`
  Skips elsewhere. Uses stub model + real worker/worklet/storage/policies.
- macOS: fake-media captures hang in session without desktop login. Run browser in Linux and connect via `playwright run-server`.
