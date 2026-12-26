# Add `bundleImmutable` flag to /api/health and migrate client gates

## Why

Three client UI gates and one server gate use `launchSource === "electron"` as a **proxy** for "this install has no in-place per-package mutation target" (verified against develop `b3b815ca5`):

| Site | Intent | Current check |
|---|---|---|
| `packages/client/src/App.tsx:2317` | Render the pi-core update badge only when packages can be updated in place | `launchSource !== null && launchSource !== "electron"` |
| `packages/client/src/components/packages/PiUpdateBadge.tsx:22` | Badge self-gate (same intent) | `launchSource === null \|\| launchSource === "electron"` → `return null` |
| `packages/client/src/components/packages/UnifiedPackagesSection.tsx:132` | Hide the Core pi rows in Settings → Add-ons | `hideCoreGroup = launchSource === "electron"` |
| `packages/server/src/pi/pi-core-updater.ts:364` | Never run pi's own self-updater against a read-only bundle (added by #1341) | `this.launchSource() !== "electron"` |

This conflates two orthogonal concerns:

1. **Who started the server** (`Electron`, `Bridge`, `Standalone`) — owned by `dashboard-starter-identity`.
2. **Can pi-core packages be mutated in place** — today true iff the starter is not Electron, but that is an implementation fact, not a contract.

The proxy leaks the model:

- **Future immutable transports** (Snap, Flatpak, MSIX, read-only container) would force every gate to learn new starter values. A first-class flag keeps the gates fixed; only the starter value and its one derivation change.
- **Documentation honesty** — `docs/service-bootstrap.md` line 27 calls the gate a proxy for "immutable bundle". Fixing the contract retires the caveat.
- **Conceptual asymmetry** — Bridge and Standalone are server-identical; branching on `launchSource` for an install-topology property separates starters for the wrong reason.

**Not `runtime.updatable`.** `electron-runtime-overlay-updates` (archived 2026-09-28) added `/api/health.runtime.updatable`, meaning "runtime overlay updates are available"; its spec says it SHALL NOT change pi-core per-package control visibility, and its `design.md:155` keeps this change valid. Under Electron an overlay can replace the whole runtime, so the install root is no longer literally read-only — the contract here is therefore **"no in-place per-package mutation"**, not "install root read-only". It describes what the install supports, not what the server refuses: `POST /api/pi-core/update` and the updater's npm branch are unchanged and do not reject on it. The two flags coexist: `bundleImmutable` gates per-package pi-core controls; `runtime.updatable` gates runtime-overlay UI.

### Stays on `launchSource` (Electron orchestration, not install topology)

- `packages/client/src/App.tsx:2318` — `RuntimeUpdateBadge` (Electron runtime-overlay UI).
- `packages/client/src/components/settings/pages/lazy-parts.tsx:19` — `ElectronRuntimeUpdates` (runtime-overlay section).
- `packages/client/src/components/settings/PiRuntimeSection.tsx:323` — "pointing outside the immutable Electron bundle" warning; its text names the Electron bundle specifically.
- `packages/server/src/routes/system-routes.ts:1634-1635` — `/api/electron/reextract` gate (asks Electron to restart the server).
- `packages/server/src/routes/system-routes.ts:1169` — Electron-only runtime-request bootstrap.
- `packages/server/src/routes/runtime-routes.ts:113`, `packages/server/src/runtime-overlay/runtime-health.ts:59` and `:123`, `packages/server/src/server.ts:3833` — runtime-overlay gates.
- `packages/shared/src/electron-restart.ts:14` — Electron-owned restart.
- `packages/server/src/cli.ts:467` and `:742` — CLI owner wording / boot-parent checks.

## What Changes

- **Pure helper** — `computeBundleImmutable(launchSource: LaunchSource): boolean` in `packages/shared/src/dashboard-starter.ts`, beside the flat-string `LaunchSource` (`:48`) and `parseLaunchSource` (`:50`). Body today: `launchSource === "electron"`. Not the discriminated union in `launch-source-types.ts`.
- **Health endpoint** — the `/api/health` handler (`system-routes.ts`, `launchSource` at `:1322`) adds `bundleImmutable: computeBundleImmutable(parseLaunchSource(process.env))`. Additive; `starter` stays absent; no shared `HealthResponse` type is introduced (none exists).
- **Server updater gate** — `pi-core-updater.ts:364` uses `!computeBundleImmutable(this.launchSource())`. Same behaviour; the injected `launchSource` seam stays.
- **Client hook** — `packages/client/src/hooks/useBundleImmutable.ts` returning `boolean | null`, modelled on `useLaunchSource.ts` (module cache + `inflight` dedup; `null` while loading, on probe failure, or when the field is absent). Three differences: the cache check is `!== null` (`false` is a valid value), `inflight` is cleared after a `null` result so a later mount retries, and the probe and cache use `getApiBase()`, so switching to another dashboard server re-reads the flag.
- **Client gate migration (fail-closed)** — all three proxy sites read `useBundleImmutable()`:
  - `App.tsx:2317` → `{bundleImmutable === false && <PiUpdateBadge />}`.
  - `PiUpdateBadge.tsx:22` → `if (bundleImmutable !== false) return null;`.
  - `UnifiedPackagesSection.tsx:132` → `hideCoreGroup = bundleImmutable !== false` (Core rows hidden while loading — human decision Q1).
  - `UnifiedPackagesSection.tsx:308-311` → `updateCount` omits Core updates while `hideCoreGroup` is true. Today Electron can show "Updates (1)" with no matching row; fail-closed loading would spread that to every install.
  - Orphaned `useLaunchSource` imports in `PiUpdateBadge.tsx` and `UnifiedPackagesSection.tsx` are removed.
- **Documentation** (DocScribe) — `docs/service-bootstrap.md:27`, `docs/architecture.md:2223`, `:3905` and `:3936`, `docs/electron-immutable-bundle.md:28`; `docs/service-bootstrap.agent.md:11` repeats the proxy caveat and `:9` mentions `useLaunchSource()` as an arm-aware UI reader and is aligned. Per-file records: `packages/shared/src/dashboard-starter.ts.AGENTS.md`, `packages/client/src/components/packages/{UnifiedPackagesSection,PiUpdateBadge}.tsx.AGENTS.md`, `packages/client/src/hooks/useLaunchSource.ts.AGENTS.md`, the `PiUpdateBadge.tsx` row in `packages/client/src/components/packages/AGENTS.md`, the `pi-core-updater.ts` and `system-routes.ts` records, and a new hooks row for `useBundleImmutable.ts`.

Mockup: skipped - visibility gating of existing elements only; no new or changed visual design.

## Capabilities

### Modified Capabilities

- `dashboard-starter-identity` — ADDED requirements: `bundleImmutable` on `/api/health`, the `computeBundleImmutable` helper, and client and updater gates on per-package immutability. Existing requirements unchanged.
- `pi-core-version-ui` — MODIFIED "Settings panel version section" and "Header update badge": Core pi rows and the badge show only while `bundleImmutable` is `false`.
- `pi-core-version-check` — MODIFIED: records the existing rule that an immutable install skips pi's own updater.
- `addons-feature-catalog` and `settings-panel` — MODIFIED: the Updates tab lists and counts pi core only while `bundleImmutable` is `false`, and does not claim "up to date" while it is unknown.

## Impact

- **Behaviour** — Electron/Bridge/Standalone render identically once health resolves. Two deliberate deltas: the Core pi rows are now hidden (not shown) while `/api/health` is in flight or failed, matching the badge's existing fail-closed handling; and the Updates tab count no longer includes hidden Core updates.
- **Forward path** — a new immutable transport adds its `LaunchSource` value (and `DASHBOARD_STARTER` mapping) and one case in `computeBundleImmutable`; no gate changes.
- **Backwards compatibility** — `launchSource` unchanged; the new field is additive. A new client against an older server sees `null` → pi-core badge and Core rows hidden (fail-closed); acceptable for a transient skew.
- **Migration / rollback** — no persisted state, no migration. Rollback = revert the commit; the field is unused by any other reader.
- **Code impact** — ~70 LOC: shared helper, one health field, one updater gate, one hook, three client gate edits, one count fix, tests.
- **Sequencing** — first in the `electrun-execution` group order; no dependency on other active changes.
- Docs: none - no end-user page describes the Core rows or the badge while the health probe is loading; steady-state UI is unchanged on every install.
- **Out of scope**: migrating Electron-orchestration gates (list above); filesystem probing in `computeBundleImmutable`; deprecating `launchSource`; a shared `HealthResponse` type; a user-facing override flag; using the `add-bundle-mode-marker` manifest (`installMode`) as an input.

## Discipline Skills

Triggers `review-code` as the standard pre-commit gate after 6.1 is green; no other eng-disciplines skill applies (no auth/secrets/untrusted-input change — the field is a derived boolean on an existing public route — no latency budget, no new endpoint/job/external call, no irreversible step).
