# DOX — packages/codegraph-plugin/src/server

Files in this directory. One row per file. See change: add-codegraph-code-plane.

| File | Purpose |
|------|---------|
| `codegraph-routes.ts` | `mountCodegraphRoutes(fastify,{driver,knownCwds,registry,admitOptions?,logger?})`. Encapsulated rate-limited scope. GLOBAL cwd-less: GET `/api/codegraph/binary[?refresh=1]` (refresh = `driver.invalidate()` then resolve), POST `/api/codegraph/binary/install` (single-flight; `driver.install` → `invalidate` → `resolve`; 409 `{error:<InstallFailure>,detail}`). FOLDER `?cwd=`: GET `/status` (index + job state, no binary facts; removed folder → `folderMissing`), POST `/init` `/sync` `/index` → 202 `{status,jobId,kind}` or 409 `binary-unavailable`/`folder-missing`. cwd admitted like kb: `admitCwd`+`admissionAllows`, 400 `missing-cwd` / 403 `cwd-not-allowed` / 503 `cwd-admission-unavailable`. No `holdCwdDenial` (host `CWD_HOLD_ORIGINS` is closed). Never imports `node:child_process`. |
| `index.ts` | Server entry. `registerPlugin(ctx)` → `registerWithDriver(ctx, createDriver())`. Consumes `host.knownFolderCwds` (falls back to session cwds) + `host.cwdAdmissionOnIndeterminate`. `registerWithDriver` = test seam for a fake driver. |
| `job-registry.ts` | `CodegraphJobRegistry`. One job per cwd; `start(cwd,kind,fn)` coalesces onto running job; `running` set synchronously. `fn` returns `DriverResult<void>`; `error`/`unavailable` → job `error` (machine code + detail ≤500). Promise never rejects. No cancel, no numeric progress (driver exposes none). Clone of kb `job-registry.ts`, trimmed. |
| `__tests__/codegraph-routes.test.ts` | Real Fastify + fake driver. Global scope same answer for any cwd; install order install→invalidate→resolve; typed failures; single-flight; admission 400/403/503 on all 4 folder routes; status projection; job 202 + coalesce + failure; 409 no binary. |
| `__tests__/job-registry.test.ts` | Job lifecycle: running→done/error, coalescing, per-cwd independence, error retention + clear, throwing job, detail truncation. |
| `__tests__/plugin-entry.test.ts` | Entry wiring with fake ctx: consumes host seams, mounts routes, admits known folder, refuses unknown. |
| `__tests__/helpers/fake-driver.ts` | `fakeDriver(over)`: `vi.fn` per `Driver` method, defaults = resolved PATH binary + ready index. Exports `BINARY`, `UNRESOLVED`, `indexStatus`. Never spawns codegraph. |
