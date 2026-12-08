# Design — add-bundle-immutable-health-flag

Rebased 2026-12-07 onto develop `1fc6b2023` (drift audit: NEEDS-REBASE). Human decisions Q1–Q4 are binding and recorded below.

## Context

`useLaunchSource()` (`packages/client/src/hooks/useLaunchSource.ts`) returns `LaunchSource | null` from a one-shot `/api/health` probe with a module cache and an `inflight` dedup. Three client sites read it with **install-immutability** intent (`App.tsx:2337`, `PiUpdateBadge.tsx:22`, `UnifiedPackagesSection.tsx:122`); the others read it with **Electron-orchestration** intent and stay (see proposal "Stays on `launchSource`").

```mermaid
flowchart LR
  ENV["DASHBOARD_STARTER"] --> P["parseLaunchSource()"]
  P --> LS["/api/health.launchSource"]
  P --> C["computeBundleImmutable()"]
  C --> BI["/api/health.bundleImmutable"]
  RT["runtime health provider"] --> U["/api/health.runtime.updatable"]
  BI --> H["useBundleImmutable()"]
  H --> G1["App.tsx PiUpdateBadge gate"]
  H --> G2["PiUpdateBadge self-gate"]
  H --> G3["UnifiedPackagesSection hideCoreGroup"]
  LS --> O["orchestration gates (RuntimeUpdateBadge, PiRuntimeSection warning, reextract, runtime 403, cli wording)"]
  U --> R["runtime-overlay UI"]
```

## Decisions

### D1 — Contract: "no in-place per-package mutation" (Q4)

`bundleImmutable === true` means the running server offers no in-place per-package install/update target for pi-core packages. It does **not** claim the install root is read-only: under Electron the runtime overlay (`runtime.origin = overlay`) can replace the whole runtime. Whole-runtime replacement is reported by `runtime.updatable`, which stays orthogonal and is never an input to `computeBundleImmutable`.

### D2 — Helper lives in `packages/shared/src/dashboard-starter.ts`

It takes the flat-string `LaunchSource` (`dashboard-starter.ts:48`) and sits beside `parseLaunchSource` (`:50`). `launch-source-types.ts` holds the unrelated discriminated union (`SourceKind`) and is not touched. Pure: no env, filesystem or process reads.

### D3 — No shared `HealthResponse` type (Q3)

No such type exists; health readers use ad-hoc shapes (`server-identity.ts`, `doctor-core.ts`, `starterFromHealth`). Introducing one is a scope expansion. The hook reads `body.bundleImmutable` with a local narrow type, as `useLaunchSource` does.

### D4 — Hook returns `boolean | null`, gates fail closed (Q1)

`useBundleImmutable()` returns `null` while loading, on a non-OK/failed probe, and when the field is absent or not a boolean (older server). Every migrated gate shows pi-core mutation UI only on `bundleImmutable === false`:

| Value | PiUpdateBadge (App + self-gate) | Core sub-group |
|---|---|---|
| `null` | hidden | hidden |
| `true` | hidden | hidden |
| `false` | shown (when updates exist) | shown |

Delta vs today: the Core group was shown while `launchSource` was `null`; it is now hidden. Rationale: a Core flash on Electron is worse than a ~100 ms delay elsewhere, and it matches the badge's existing fail-closed rule and E21.

### D5 — `PiRuntimeSection.tsx:243` warning stays on `launchSource` (Q2)

The warning text names the Electron bundle and concerns which pi install Electron spawns — orchestration, not per-package mutability.

### D6 — Orphan cleanup

`PiUpdateBadge.tsx` and `UnifiedPackagesSection.tsx` use `useLaunchSource` only for the migrated gate, so their imports are removed. `App.tsx` keeps `useLaunchSource()` (`:725`) for `RuntimeUpdateBadge` (`:2338`).

## Risks

- **Probe failure hides Core on Standalone/Bridge** until reload (the hook, like `useLaunchSource`, caches only successes; a failed `inflight` resolves `null`). Accepted per Q1; same as the badge today.
- **Test mocks** — existing client tests mock `useLaunchSource` → `null` and expect Core visible (`UnifiedPackagesSection.test.tsx`, `.health.test.tsx`, `.addons.test.tsx`, `PiUpdateBadge.test.tsx`, `PiUpdateBadge.electron.test.tsx`). They switch to mocking `useBundleImmutable`.
- **Contention** — `server-launch-smoke-suite` could later assert `bundleImmutable` in its smoke; not required here.

## Migration / rollback

No persisted state, no schema. Older clients ignore the field. Rollback = revert; no other reader depends on `bundleImmutable`.
