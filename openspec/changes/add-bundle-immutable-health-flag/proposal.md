# Add `bundleImmutable` flag to /api/health and migrate client gates

## Why

Three client UI gates use `launchSource === "electron"` as a **proxy** for "this install has no in-place per-package mutation target" (verified against develop `1fc6b2023`):

| Site | Intent | Current check |
|---|---|---|
| `packages/client/src/App.tsx:2337` | Render the pi-core update badge only when packages can be updated in place | `launchSource !== null && launchSource !== "electron"` |
| `packages/client/src/components/packages/PiUpdateBadge.tsx:22` | Badge self-gate (same intent) | `launchSource === null \|\| launchSource === "electron"` → `return null` |
| `packages/client/src/components/packages/UnifiedPackagesSection.tsx:122` | Hide the Core sub-group in the package manager | `hideCoreGroup = launchSource === "electron"` |

This conflates two orthogonal concerns:

1. **Who started the server** (`Electron`, `Bridge`, `Standalone`) — owned by `dashboard-starter-identity`.
2. **Can pi-core packages be mutated in place** — today true iff the starter is not Electron, but that is an implementation fact, not a contract.

The proxy leaks the model:

- **Future immutable transports** (Snap, Flatpak, MSIX, read-only container) would force every gate to learn new starter values. A first-class flag lets new transports plug in at one derivation point.
- **Documentation honesty** — `docs/service-bootstrap.md` line 27 calls the gate a proxy for "immutable bundle". Fixing the contract retires the caveat.
- **Conceptual asymmetry** — Bridge and Standalone are server-identical; branching on `launchSource` for an install-topology property separates starters for the wrong reason.

**Not `runtime.updatable`.** `electron-runtime-overlay-updates` (archived 2026-09-28) added `/api/health.runtime.updatable`, meaning "runtime overlay updates are available"; its spec says it SHALL NOT change pi-core per-package control visibility, and its `design.md:155` keeps this change valid. Under Electron an overlay can replace the whole runtime, so the install root is no longer literally read-only — the contract here is therefore **"no in-place per-package mutation"**, not "install root read-only". The two flags coexist: `bundleImmutable` gates per-package pi-core controls; `runtime.updatable` gates runtime-overlay UI.

### Stays on `launchSource` (Electron orchestration, not install topology)

- `packages/client/src/App.tsx:2338` — `RuntimeUpdateBadge` (Electron runtime-overlay UI).
- `packages/client/src/components/settings/PiRuntimeSection.tsx:243` — "pointing outside the immutable Electron bundle" warning; its text names the Electron bundle specifically.
- `packages/server/src/routes/system-routes.ts:1607-1608` — `/api/electron/reextract` gate (asks Electron to restart the server).
- `packages/server/src/routes/system-routes.ts:1158` — Electron-only runtime-request bootstrap.
- `packages/server/src/routes/runtime-routes.ts:113` — runtime-overlay route 403 gate.
- `packages/server/src/cli.ts:466` and `:737` — CLI owner wording / boot-parent checks.

## What Changes

- **Pure helper** — `computeBundleImmutable(launchSource: LaunchSource): boolean` in `packages/shared/src/dashboard-starter.ts`, beside the flat-string `LaunchSource` (`:48`) and `parseLaunchSource` (`:50`). Body today: `launchSource === "electron"`. Not the discriminated union in `launch-source-types.ts`.
- **Health endpoint** — the `/api/health` handler (`system-routes.ts:1171`, `launchSource` at `:1295`) adds `bundleImmutable: computeBundleImmutable(parseLaunchSource(process.env))`. Additive; `starter` stays absent; no shared `HealthResponse` type is introduced (none exists).
- **Client hook** — `packages/client/src/hooks/useBundleImmutable.ts` returning `boolean | null`, mirroring `useLaunchSource.ts` (module cache + `inflight` dedup; `null` while loading, on probe failure, or when the field is absent).
- **Client gate migration (fail-closed)** — all three proxy sites read `useBundleImmutable()`:
  - `App.tsx:2337` → `{bundleImmutable === false && <PiUpdateBadge />}`.
  - `PiUpdateBadge.tsx:22` → `if (bundleImmutable !== false) return null;`.
  - `UnifiedPackagesSection.tsx:122` → `hideCoreGroup = bundleImmutable !== false` (Core hidden while loading — human decision Q1).
  - Orphaned `useLaunchSource` imports in `PiUpdateBadge.tsx` and `UnifiedPackagesSection.tsx` are removed.
- **Documentation** (DocScribe) — `docs/service-bootstrap.md:27`, `docs/architecture.md:2069` and `:3526`; `docs/service-bootstrap.agent.md:9` mentions `useLaunchSource()` as an arm-aware UI reader and is aligned. Per-file records: `packages/shared/src/dashboard-starter.ts.AGENTS.md`, `packages/client/src/components/packages/{UnifiedPackagesSection,PiUpdateBadge}.tsx.AGENTS.md`, `packages/client/src/hooks/useLaunchSource.ts.AGENTS.md`, and a new hooks row for `useBundleImmutable.ts`.

## Capabilities

### Modified Capabilities

- `dashboard-starter-identity` — ADDED requirements: `bundleImmutable` on `/api/health`, the `computeBundleImmutable` helper, and client gates on per-package immutability. Existing requirements unchanged.

## Impact

- **Behaviour** — Electron/Bridge/Standalone render identically once health resolves. One deliberate delta: the Core sub-group is now hidden (not shown) while `/api/health` is in flight or failed, matching the badge's existing fail-closed handling.
- **Forward path** — a new immutable transport edits `computeBundleImmutable` only.
- **Backwards compatibility** — `launchSource` unchanged; the new field is additive. A new client against an older server sees `null` → pi-core badge and Core group hidden (fail-closed); acceptable for a transient skew.
- **Migration / rollback** — no persisted state, no migration. Rollback = revert the commit; the field is unused by any other reader.
- **Code impact** — ~60 LOC: shared helper, one health field, one hook, three gate edits, tests.
- **Sequencing** — first in the `electrun-execution` group order; no dependency on other active changes.
- **Out of scope**: migrating Electron-orchestration gates (list above); filesystem probing in `computeBundleImmutable`; deprecating `launchSource`; a shared `HealthResponse` type; a user-facing override flag; using the `add-bundle-mode-marker` manifest (`installMode`) as an input.

## Discipline Skills

Triggers `review-code` as the standard pre-commit gate after 6.1 is green; no other eng-disciplines skill applies (no auth/secrets/untrusted-input change — the field is a derived boolean on an existing public route — no latency budget, no new endpoint/job/external call, no irreversible step).
