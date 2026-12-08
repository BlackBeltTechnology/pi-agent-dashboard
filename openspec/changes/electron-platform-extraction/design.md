## Context

The archived parent `2026-05-10-consolidate-platform-handlers` deferred its Step 6 (Electron-API-bound branches) to this change and synced a main-spec requirement (`platform-primitives` › "Electron platform module for Electron-API concerns") that prescribes `packages/electron/src/platform/`. The directory does not exist. Since May, `lib/app-menu.ts`, `lib/tray.ts` and `lib/bundled-node.ts` have grown (Servers submenu, tray ownership menu, runtime overlay, browser relay, `getBundledNodeDir`), and the requirement no longer matches the code:

| Requirement says | Code on `develop` (2026-12-07) |
|---|---|
| `getTrayIcon(): NativeImage` | inline in `lib/tray.ts:97-105`; dev/packaged resolution via `resourcePath()` (`lib/tray.ts:36`, `app.isPackaged` gate) |
| darwin "dock-hide" | `main.ts:652-657` → `event.preventDefault(); mainWindow?.hide()`; `app.dock.hide()` never existed |
| `buildAppMenu(): MenuItemConstructorOptions[]` | `lib/app-menu.ts:236` `setupAppMenu()` (whole darwin template) + pure `buildWinLinuxMenuTemplate()` (`:181`) |
| `getBundledNodePath(): string \| null` in `platform/node.ts` | `lib/bundled-node.ts:35-44`, pure Node, no `electron` import, lint-guarded |

This change is the **shrunk** version (human decision): tray icon + lifecycle only, behaviour-preserving, and the requirement is corrected to match.

```mermaid
flowchart LR
  M["main.ts"] -->|"configureAppSwitches(app)"| L["platform/app-lifecycle.ts"]
  M -->|"attachCloseToHide(win, {isQuitting, hideMainWindow})"| L
  M -->|"registerWindowAllClosed(app, {...onQuit: requestQuit})"| L
  T["lib/tray.ts createTray()"] -->|"getTrayIcon({resolvePath: resourcePath})"| I["platform/tray-icon.ts"]
  I --> E["electron nativeImage"]
  AM["lib/app-menu.ts"] -. "unchanged" .- X(( ))
  BN["lib/bundled-node.ts"] -. "unchanged" .- X
```

## Goals / Non-Goals

**Goals:**
- Remove the five inline branches in `lib/tray.ts` and `main.ts` into `packages/electron/src/platform/`, each helper taking an injectable `platform` (shared `platform/` pattern).
- Byte-for-byte equivalent behaviour on every OS, including macOS close-to-hide.
- Shrink the `no-direct-platform-branch.test.ts` allowlist by `lib/tray.ts` and `main.ts`.
- Make the `platform-primitives` requirement describe reality.

**Non-Goals:**
- Moving the app menu (`lib/app-menu.ts`) or the bundled Node helpers (`lib/bundled-node.ts`).
- Migrating the other allowlisted Electron files (`dependency-detector`, `doctor`, `server-lifecycle`, `app-menu`, `bundled-node`, `dependency-installer`).
- Deleting `lib/tray.ts` or changing its exports (`createTray`, `buildTrayMenuTemplate`, `TrayOwnership`, …).
- Any user-visible behaviour change (notably: no `app.dock.hide()`).

## Decisions

### D1 — Companion module for Electron-API code only
**Choice**: `packages/electron/src/platform/` holds only code that touches the `electron` API (`nativeImage`, `App`, `BrowserWindow`). Pure-Node branches stay where they are or go to `packages/shared/src/platform/`.

**Rationale**: `packages/shared` must not depend on `electron` (server runs on bare Node). `bundled-node.ts` imports no electron, so the companion-module rationale does not apply to it; it stays in `lib/` with its `string | null` contract and its dirname-chain lint.

**Alternatives**: move `bundled-node.ts` into `electron/platform/node.ts` (rejected — wrong layer, same-name contract churn, 3 call sites); move it to shared (rejected — out of shrunk scope, resource-path logic is Electron-packaging specific).

### D2 — Injection pattern matches shared/platform
**Choice**: every helper accepts optional `platform?: NodeJS.Platform` (default `process.platform`); `configureAppSwitches` also takes `env?` (default `process.env`).

**Rationale**: same as `packages/shared/src/platform/process.ts:killProcess`. All branches are unit-testable on one OS without mutating `process.platform`. The helpers compare an injected variable, so the guard regex (`process\.platform\s*(===|!==)`) does not fire inside them anyway, and `packages/electron/src/platform/` is already allowlisted.

### D3 — Tray icon: pure spec + thin NativeImage factory
**Choice**:
- `trayIconSpec(platform = process.platform): { file: "trayTemplate.png" | "icon.ico" | "icon.png"; template: boolean }` — pure.
- `getTrayIcon({ resolvePath, platform? }): NativeImage` — `nativeImage.createFromPath(resolvePath(spec.file))`, then `setTemplateImage(true)` when `spec.template`.
- `lib/tray.ts` keeps `resourcePath()` and calls `getTrayIcon({ resolvePath: resourcePath })`.

**Rationale**: the old plan (`getTrayIcon(): string` defaulting to `process.resourcesPath`) would have dropped the template flag and broken the dev fallback (`resourcePath()` serves `packages/electron/resources/` when `!app.isPackaged`). Injecting the resolver keeps resolution identical and keeps `app` out of the helper. `tray-icon-asset.test.ts` still guards the asset itself.

### D4 — Lifecycle: three narrow registrars, not one `configureAppLifecycle(app)`
**Choice** (`app-lifecycle.ts`, type-only `electron` imports):
- `configureAppSwitches(app, { platform?, env? })` — linux and `!env.ELECTRON_OZONE_PLATFORM_HINT` (unset or empty string; only a non-empty value suppresses) → `app.commandLine.appendSwitch("ozone-platform-hint", "auto")`. Called at the same module-top-level spot in `main.ts` (after the CDP switch, before `app` is ready).
- `attachCloseToHide(win, { isQuitting, hideMainWindow, platform? })` — registers `win.on("close", e => { if (!isQuitting() && platform === "darwin") { e.preventDefault(); hideMainWindow(); } })`. Called inside `createMainWindow()` where the old handler sat, with `hideMainWindow: () => mainWindow?.hide()`.
- `registerWindowAllClosed(app, { hasMainWindow, isStartingUp, onQuit, platform? })` — registers `app.on("window-all-closed", …)` calling `onQuit()` when `platform !== "darwin" && !hasMainWindow() && !isStartingUp()`. `main.ts` passes `requestQuit`.

**Rationale**: the close handler is per window (registered in `createMainWindow()`), the ozone switch must run pre-ready at module load, and `window-all-closed` is app-level — a single startup `configureAppLifecycle(app)` cannot attach all three at the right time. `isQuitting`, `mainWindow` and `isStartingUp` are mutable module `let`s in `main.ts`, so they are passed as getters, read at event time. `requestQuit` (not `app.quit()`) is kept so the quit guard / async shutdown path is unchanged.

The hide target is an injected accessor, not a captured `win.hide()`: `main.ts:607` reassigns the global `mainWindow` on every `createMainWindow()`, and a startup exception after the first window exists (e.g. `createTray` at `:907`) falls through to a second `createMainWindow()` at `:951` without closing the first. A close on the older window then hides the event-time `mainWindow`, not itself. The accessor preserves that exactly (U17); fixing it is out of scope.

### D5 — Tests: unit for every helper, CI boot smoke, short manual check
**Choice**:
- Unit (electron vitest project): `platform-tray-icon.test.ts` (`vi.mock("electron", …)` exposing a `nativeImage.createFromPath` spy; the generic `vi.hoisted` + `vi.mock("electron")` pattern follows `src/__tests__/app-menu.test.ts:10-21`, which does not itself mock `nativeImage`) and `platform-app-lifecycle.test.ts` (fake `app`/`win` objects; no electron mock needed — type-only import).
- Repo guard: `no-direct-platform-branch.test.ts` with the shrunk allowlist (root vitest, shared project).
- System: `qa/tests/09-electron-mac-launch.sh` (packaged macOS app boots and serves), run by dispatching `CI Electron (on-demand)` with `legs=darwin` on the PR branch (PR CI does not run it).
- Baseline: the electron suite already has 6 unrelated failures on `develop` (`server-lifecycle-spawn-options` ×5, `health-check` ×1); red/green uses the named files, the full suite is compared to a recorded pre-change baseline.
- Manual: tray icon visible, macOS close hides (dock icon stays), restore from tray/dock, quit from tray.

**Rationale**: the old D6 assumed lifecycle code needs a live Electron runtime; with injected fakes it does not. The CI launch smoke replaces the manual `npm run make` baseline for boot; only native presentation (tray rendering, hide/restore) still needs eyes.

## Risks / Trade-offs

- **Event-time reads** — passing values instead of getters would freeze `isQuitting`/`isStartingUp`. → Mitigation: getter-typed options; unit tests flip the getter between registration and emit (T-plan U11, U16).
- **Ozone switch timing** — must stay before `app` ready. → Mitigation: call site stays at the same top-level position; no `whenReady` wrapper.
- **Concurrent edits to `main.ts`** (`add-bundle-mode-marker`, later in the group) → textual only, different region; this change lands first.
- **Manual check covers macOS only** — linux/win32 branches are unit-tested via injection; optional VM spot check.

## Migration Plan

1. Tests first: write both platform unit tests and shrink the guard allowlist → red.
2. Add `platform/{tray-icon,app-lifecycle,index}.ts` → unit tests green.
3. Migrate `lib/tray.ts` and the three `main.ts` sites → guard green.
4. Type-check, electron vitest, root vitest; `review-code`.
5. Docs rows + DocScribe paragraph.
6. Dispatched CI macOS launch smoke + manual checklist.

**Rollback**: single `git revert`. No data, config, IPC or API contract.

## Open Questions

None. Scope, close semantics, spec home and smoke gate were decided by the human on 2026-12-07.
