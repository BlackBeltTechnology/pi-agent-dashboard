# Design — add-bundle-immutable-health-flag

Rebased onto develop `b3b815ca5` (previously `1fc6b2023`; the Add-ons and settings reworks #1279, #1341, #1346, #1355, #1363 moved the anchors). Human decisions Q1–Q4 are binding and recorded below; Q5 (updater gate, D7) and Q6 (probe retry, D4) were added in this rebase.

## Context

`useLaunchSource()` (`packages/client/src/hooks/useLaunchSource.ts`) returns `LaunchSource | null` from a one-shot `/api/health` probe with a module cache and an `inflight` dedup. Three client sites read it with **install-immutability** intent (`App.tsx:2317`, `PiUpdateBadge.tsx:22`, `UnifiedPackagesSection.tsx:132`); the others read it with **Electron-orchestration** intent and stay (see proposal "Stays on `launchSource`").

```mermaid
flowchart LR
  ENV["DASHBOARD_STARTER"] --> P["parseLaunchSource()"]
  P --> LS["/api/health.launchSource"]
  P --> C["computeBundleImmutable()"]
  C --> BI["/api/health.bundleImmutable"]
  RT["runtime health provider"] --> U["/api/health.runtime.updatable"]
  C --> UP["pi-core-updater self-update gate"]
  BI --> H["useBundleImmutable()"]
  H --> G1["App.tsx PiUpdateBadge gate"]
  H --> G2["PiUpdateBadge self-gate"]
  H --> G3["UnifiedPackagesSection hideCoreGroup"]
  LS --> O["orchestration gates (RuntimeUpdateBadge, PiRuntimeSection warning, reextract, runtime 403, cli wording)"]
  U --> R["runtime-overlay UI"]
```

## Decisions

### D1 — Contract: "no in-place per-package mutation" (Q4)

`bundleImmutable === true` means the running install has no supported in-place per-package install/update target for pi-core packages. It describes the install; it is not an enforcement switch: under Electron the updater still takes its npm branch when `POST /api/pi-core/update` is called directly (pinned by `pi-core-updater.test.ts`). It does **not** claim the install root is read-only: under Electron the runtime overlay (`runtime.origin = overlay`) can replace the whole runtime. Whole-runtime replacement is reported by `runtime.updatable`, which stays orthogonal and is never an input to `computeBundleImmutable`.

### D2 — Helper lives in `packages/shared/src/dashboard-starter.ts`

It takes the flat-string `LaunchSource` (`dashboard-starter.ts:48`) and sits beside `parseLaunchSource` (`:50`). `launch-source-types.ts` holds the unrelated discriminated union (`SourceKind`) and is not touched. Pure: no env, filesystem or process reads.

### D3 — No shared `HealthResponse` type (Q3)

No such type exists; health readers use ad-hoc shapes (`server-identity.ts`, `doctor-core.ts`, `starterFromHealth`). Introducing one is a scope expansion. The hook reads `body.bundleImmutable` with a local narrow type, as `useLaunchSource` does.

### D4 — Hook returns `boolean | null`, gates fail closed (Q1)

`useBundleImmutable()` returns `null` while loading, on a non-OK/failed probe, and when the field is absent or not a boolean (older server). Every migrated gate shows pi-core mutation UI only on `bundleImmutable === false`:

| Value | PiUpdateBadge (App + self-gate) | Core pi rows + their share of the Updates count |
|---|---|---|
| `null` | hidden | hidden |
| `true` | hidden | hidden |
| `false` | shown (when updates exist) | shown |

The hook is modelled on `useLaunchSource` with three differences:

- **Cache check is `cached !== null`.** `useLaunchSource` uses `if (cached)`, which would treat a cached `false` as a miss.
- **A `null` result clears `inflight` (Q6).** `useLaunchSource` keeps the settled promise, so one failed probe would hide the Core rows until a page reload. Clearing it lets the next mount retry. There is no timer or backoff; concurrent mounts still share one request.
- **The probe and the cache follow the API base.** The client can switch servers without a reload (`App.tsx` `handleServerSwitch`), and the pi-core version and update calls use `getApiBase()`. The hook fetches `${getApiBase()}/api/health`, keys `cached` and `inflight` by that base, and uses it as the effect dependency. It returns a value only if that value was resolved for the current base; right after a switch, and if the new probe fails, it returns `null`. A late answer from the old server is ignored. Otherwise a Standalone page switched to an Electron server would keep offering updates. `useLaunchSource` has the same flaw; it is not changed here.

Delta vs today: the Core rows were shown while `launchSource` was `null`; they are now hidden. Rationale: a Core flash on Electron is worse than a ~100 ms delay elsewhere, and it matches the badge's existing fail-closed rule and E21.

### D5 — `PiRuntimeSection.tsx:323` warning stays on `launchSource` (Q2)

The warning text names the Electron bundle and concerns which pi install Electron spawns — orchestration, not per-package mutability.

### D6 — Orphan cleanup

`PiUpdateBadge.tsx` and `UnifiedPackagesSection.tsx` use `useLaunchSource` only for the migrated gate, so their imports are removed. `App.tsx` keeps `useLaunchSource()` (`:790`) for `RuntimeUpdateBadge` (`:2318`) and gains `useBundleImmutable()`; `bundleImmutable` joins the memo dependency list (`:2336`). The `useLaunchSource.ts` header comment, which tells pi-core consumers to fail open, is corrected.

### D7 — Server updater gate uses the helper (Q5)

`pi-core-updater.ts:364` skips pi's own self-updater when the launch source is Electron because the bundle is read-only. That is install immutability, not orchestration, so it becomes `!computeBundleImmutable(this.launchSource())`. The injected `launchSource` option stays, and behaviour is unchanged. The npm fallback branch and `POST /api/pi-core/update` are not touched.

### D8 — Updates count follows the Core gate

`updateCount` (`UnifiedPackagesSection.tsx:308-311`) adds `updatableCore.length` even when Core rows are hidden, while the Updates tab itself receives `[]`. The count adds Core updates only when `hideCoreGroup` is false. While `bundleImmutable` is `null` the empty tab says "No add-on updates found." instead of "Everything is up to date", because a pi update may exist. It is a new prop and text rather than `checked={false}`: after a failed probe, "Checking for updates…" would never end.

## Risks

- **Versions after a server switch** — `usePiCoreVersions` does not refetch when the API base changes, so an Add-ons page left open across a switch can show the old server's versions until its next fetch. This exists today for non-Electron switches; accepted, not changed here.
- **Probe failure hides Core on Standalone/Bridge** until a consumer mounts again (e.g. reopening Settings → Add-ons), when the hook retries (D4). The always-mounted header badge stays hidden until reload. Accepted per Q1; same as the badge today.
- **Test mocks** — ten client test files mock `useLaunchSource` for a migrated component and switch to `useBundleImmutable`: `UnifiedPackagesSection{,.health,.addons,.details,.unsupported-platform}.test.tsx`, `AddonUninstallError.test.tsx`, `AddonToggleConfirm.test.tsx`, `AddonFeatureRow.test.tsx`, `PiUpdateBadge{,.electron}.test.tsx`. Three more render `UnifiedPackagesSection` with no hook mock and pass today only because `null` is fail-open: `unified-packages-section-core-cross-domain-queue`, `unified-packages-section-core-survives-unmount` and `unified-packages-section-visible-queue` (`.test.tsx`); they need a `useBundleImmutable → false` mock or every `pi-core-row-*` lookup throws. `UnifiedPackagesSection.auto-check.test.tsx` also renders unmocked but asserts no Core row; it gets the same mock for determinism. Left unmocked, the new hook would call `/api/health` through their fetch stubs. `promise-guard-narrowing.test.tsx` tests `useLaunchSource` itself and stays.
- **Contention** — `server-launch-smoke-suite` explicitly excludes asserting `bundleImmutable`; no overlap.

## Migration / rollback

No persisted state, no schema. Older clients ignore the field. Rollback = revert; no other reader depends on `bundleImmutable`.
