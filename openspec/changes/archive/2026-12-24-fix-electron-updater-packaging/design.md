# Design

## Context

See proposal.md (Why). Current state, verified against the 0.12.1 `app.asar` and the source:

- `packages/electron/vite.main.config.ts:5-10`: `nodeExternals` = Node builtins, `electron`, `electron-updater`. `lib.formats: ["es"]`. `ws` is bundled (see `add-operator-browser-relay`).
- `packages/electron/package.json`: `"type":"module"`. The asar holds `.vite/build/{main.js, legacy-managed-dir-*.js, preload*.js}` and `package.json`, with no `node_modules`.
- `packages/electron/src/lib/app-updater.ts` uses bare `require` at `:116-117`, `:133-134`, `:180`, `:246` and `:360`. It is the only main-process source that does. In `main.js` these calls stay verbatim, and the file declares no `require` binding, so every one of them throws `ReferenceError` in a packaged build.
- Preload configs (`vite.preload*.config.ts`) emit `cjs`, where a sandboxed `require` exists. Their constraints are different and they stay out of this guard.
- `qa/tests/09-electron-mac-launch.sh` already launches the packaged `.app` on both macOS legs (`_electron-build.yml:1055`) and waits for `/api/health`. `initAutoUpdater` runs from `startUpdaters()` (`packages/electron/src/main.ts:700`).

## Goals / Non-Goals

**Goals:** the updater, and its logging, work in the packaged app on all platforms. Any future ESM/CJS mismatch or externalized runtime dependency in the main build fails the build. A real packaged launch proves the updater loads.

**Non-Goals:** signing or notarization, preload bundle rules, and any updater UX beyond the error detail.

## Decisions

- **D1 (durable): main-process code is self-contained ESM; third-party modules are bundled.**
  - *Context:* the main bundle is ESM in an asar without `node_modules`.
  - *Choice:* `app-updater.ts` imports `electron`, `node:fs` and `node:path` statically. It loads `electron-updater` with a dynamic `import("electron-updater")`, which Rollup bundles into a sibling chunk, and takes `default.autoUpdater` (CJS interop). `electron-updater` leaves the externals. The main config sets `build.commonjsOptions.ignoreTryCatch: false`: by default Rollup leaves a `require` inside `try` verbatim, and `sax` (an `electron-updater` dependency) has `try { require("stream") }`, which would throw in ESM and trip D2's guard. Because the updater chunk shares CommonJS helpers with the main code, Rollup emits `main.js` as a small facade over a hashed `main-*.js` chunk; the package entry stays `main.js`, and all chunks stay in `.vite/build/`, so `import.meta.url`-relative paths are unaffected. Evaluating `electron-updater` runs a lot of code at load time (`fs-extra`/`graceful-fs` and every platform updater class). Keeping it in a lazily loaded chunk means a throw there cannot kill `main.js` before `app.whenReady`. It stays inside D3's `try`.
  - *Rejected:*
    - (a) `createRequire(import.meta.url)`. It fixes `require`, but `electron-updater` still does not resolve without `node_modules`.
    - (b) Copying `electron-updater` and its dependency tree into the asar with a Forge hook. That is a second dependency-resolution path under pnpm's hoisted layout, and it adds files against the budget.
    - (c) Resolving it from `resources/server/node_modules`. Not viable: the server's package tree does not contain `electron-updater`.
    - (d) A static `import electronUpdater from "electron-updater"`. It is simpler, but it evaluates the whole updater tree when `main.js` loads, so any throw there would crash the app at startup instead of degrading to "Updater unavailable".
  - Electron's own `app` and `autoUpdater` are always present at runtime, so importing them statically is safe.
- **D2: the guard is a Rollup `generateBundle` plugin registered in `vite.main.config.ts`.** Forge merges that file into its own main config (`@electron-forge/plugin-vite` `getConfig`, which adds `conditions:['node']`, `minify`, and the externals `electron`, `electron/common`, `electron/main`), so the guard sees the bundle that actually ships.
  - For each output chunk it checks `chunk.imports` and `chunk.dynamicImports` against an allowlist: `module.builtinModules` (bare and `node:`), `electron`, `electron/*`, and the build's own chunk file names.
  - It walks `this.parse(chunk.code)` and flags every `Identifier` reference named `require`, other than a non-computed property key or member property. That covers `require(x)`, `require.resolve(x)`, `require.cache` and aliasing (`const r = require`), with no declaration exemption. Rollup's CommonJS transform emits its own helper names, and minification renames locals, so an identifier named `require` in the output is an unconverted CommonJS call or a local that kept that name. With `ignoreTryCatch: false` (D1) the fixed bundle has none. Prefer fixing the conversion over an exemption: an exemption hides the whole chunk, and chunk names carry a content hash, so an entry must match the hash-free name prefix.
  - Violations call `this.error(...)` with the chunk and the specifier. For a `require` violation the specifier is the literal first argument of the call, or none when there is no literal. A bare `require("electron-updater")` never appears in `chunk.imports`, so this is the only way the original defect gets named.
  - It runs inside every Forge packaging leg, so no workflow change is needed. Verification uses `electron-forge package`, not a standalone `vite build`, which resolves with different conditions.
  - Accepted gap: `createRequire(import.meta.url)(x)` and computed `import(x)` are not detected; the spec scopes them out. `packages/shared` uses `createRequire` on purpose to resolve runtime-external paths (for example tool-registry `requireModule`), so banning it would break legitimate code.
- **D3: the updater is obtained in one place with memoised failure.** `loadAutoUpdater()` (async) does `await import("electron-updater")` and reads `.default.autoUpdater` inside one `try`; the getter builds the platform updater and can throw. The result is cached. `initAutoUpdater` stays synchronous for its caller: it starts the load and wires listeners and timers when the load resolves. The returned cleanup cancels a pending wiring. `checkForUpdatesNow()` awaits the load. `downloadAndInstall`/`quitAndInstall` use the cached instance. The first error is stored, `logUpdate("error", …)` is called once, and later calls return `null` without logging again. All four call sites share this.
  - The load is asynchronous even when `__setTestAutoUpdater(fake)` is set, so tests follow the production path. A fake bypasses the cached instance and the memoised failure. Suites that emit events right after `initAutoUpdater()` must first let the load settle: with async wiring, 13 of the `app-updater-attempt.test.ts` tests fail until their `setup()` does.
  - `initAutoUpdater` logs `info "auto-updater ready v<version>"` after wiring its listeners.
  - `checkForUpdatesNow()` builds the message `Updater unavailable in this build — see <log path>`, using `no update log available` when `getUpdateLogPath()` is `null`. `app-menu.ts` already shows `result.message` as the detail, so it does not change.
- **D4: runtime proof via the existing launch smokes.** The macOS smoke (`09`, CI) and the Linux smoke (`08`, QA VM) record the byte size of every existing `electron-main.log` before launch (macOS: under `~/Library/Logs`; Linux: under `~/.config`). After `/api/health` they poll the bytes appended to each of those files, or new ones, for up to 30 s, looking for `auto-updater ready`. The Linux script's health deadline is raised from 90 s to 300 s, so both smokes meet the same contract. They are non-destructive: no log is deleted, so a local run keeps the developer's own update log. It is a presence assertion, so it cannot pass if logging is broken. Scope: it proves the updater object builds in a real app. `app-update.yml` and the provider are read only at check time, which manual task 4.1 covers. Windows gets no runtime proof because the CI runner cannot launch the GUI; the guard covers it.

## Seams under test

- `findBundleViolations({ chunks })` (new, pure, exported from `packages/electron/scripts/main-bundle-guard.mjs`). It takes `{ fileName, imports, dynamicImports, ast }` per chunk, so tests feed Rollup-shaped data plus code parsed with `parseAst` exported by `vite` (a declared devDependency of `packages/electron`; the same parser `this.parse` uses) without running a build. It catches externals outside the allowlist and free `require` calls. It misses computed specifiers.
- `checkForUpdatesNow()` / `initAutoUpdater()` / `getUpdateLogPath()` through the existing `__setTestAutoUpdater` / `__setTestLogSink` seams with `vi.mock("electron")` (the existing pattern in `app-menu.test.ts`; it applies to `app-updater.ts`'s own import, not to `require("electron")` inside the externalized `electron-updater` package; it replaces the lazy-require workaround now that `electron` is statically imported and also supplies `app.getPath` for the log-path branch), plus `__setTestAutoUpdaterLoadError(err | null)` (new). The current seam can only inject a working updater, not a failing getter. Passing `null` also resets the memoised failure state between tests. This catches the once-only log, the dialog message and the absence of timers. It misses ESM-only failures, because vitest provides `require`; D2 and D4 cover those.
- CI runs only the Electron tests listed in `packages/electron/vitest.build-contract.config.ts`, so `main-bundle-guard.test.ts` and `app-updater.test.ts` are added to that list. Both are pure once the "updater not available" case uses the seam instead of loading the real package; module mocks have a precedent there (`launch-source-heap.test.ts`).
- `npx electron-forge package` (an existing command) builds with Forge's merged Vite config and so runs the guard on the bundle that ships.
- `qa/tests/09-electron-mac-launch.sh` and `08-electron-real-launch.sh` (existing) catch the updater loading in a packaged app on macOS and Linux. They miss Windows and check-time behaviour.

## Risks / Trade-offs

- [Bundling breaks an `electron-updater` internal, such as a `__dirname`-relative read] → it reads `app-update.yml` from `process.resourcesPath`. D4's ready line requires getter construction to succeed in a real `.app`. Manual task 4.1 runs one real check.
- [The CJS default-import interop shape differs (`electronUpdater.autoUpdater` vs a named export)] → the guard build plus D4 catch it on the first CI run.
- [The main build output grows by about 370 KB and two files (the updater chunk and the hashed main chunk behind the `main.js` facade)] → acceptable, and negligible against the file-count budget.
- [`ignoreTryCatch: false` turns an optional dependency's guarded `require` into a hard import] → the guard fails the build if one stays external. A trial build with Forge's merged config had no violations, and `ws` keeps its `WS_NO_*` defines.
- [Bundled `graceful-fs` (via `fs-extra`) patches the process-wide `fs.close`/`fs.closeSync` once the updater chunk loads] → it only adds EMFILE retry queueing. Accepted, because the same patch is what electron-updater ships with everywhere.
- [A bundled dependency keeps a local named `require` and trips the guard] → this fails loudly at build time. Fix the conversion first; otherwise add a commented exemption naming the chunk and the reason.

## Migration Plan

No data or config migration. Ship it in the next release. The CHANGELOG and release notes tell every user to reinstall manually once, because no prior release could self-update. Rollback is reverting the single change commit, which removes the fix and the guard together, then cutting a release.
