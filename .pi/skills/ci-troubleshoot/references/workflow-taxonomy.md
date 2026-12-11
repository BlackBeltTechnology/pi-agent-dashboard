# Workflow Taxonomy

`.github/workflows/` contains 11 workflow files: 9 entry workflows and 2 reusable workflows.

## Entry workflows

| Workflow | Trigger | Purpose | Mutates releases? |
|---|---|---|---|
| `ci.yml` | Push and pull request to `develop`, manual (always full) | Parallel jobs: `select` (affected-test selection) → `unit` ×4 (incl. the pooled `pytest-*.test.ts` wrappers and the Blender real suites) / `real-process` / `ci-scenarios` / `unit-macos` + `unit-windows` (OS pool, only when `select` sets `os_pool`), beside `ci` (guards, lint, type checks, build), `docker-plugin-load`; `ci-result` aggregates | No |
| `deploy-site.yml` | `site/**`/`packages/shell/**` push to develop, manual dispatch (release redeploy arrives via `publish.yml` `site-redeploy` dispatch — a `release:` trigger can never start a run) | Build and deploy GitHub Pages (site + shell at `/app/`) | Site only |
| `ci-e2e-electron.yml` | Path-filtered pull request, manual | Native Electron Playwright checks on Linux and Windows | No |
| `ci-electron.yml` | Manual | Build selected Electron installer matrix legs | No |
| `ci-smoke.yml` | Manual | Run the standalone installation smoke matrix | No |
| `nightly-tests.yml` | Daily cron `0 3 * * *`, manual | Full sharded vitest suite incl. the slow tier and the serial `budget` lane (`*.budget.test.*`); no `concurrency` group. First attempt of a red scheduled night writes the `nightly-attempt-1` record and defers the issue; the rerun then reports (issue only if it fails again; "Passed on rerun (flaky)" lists what passed). A deferred first attempt exits red, that is expected | No |
| `nightly-tests-rerun.yml` | `workflow_run` of `Nightly tests` completed (failure or cancelled, attempt 1, scheduled, develop) | Reads the `nightly-attempt-1` record; when `deferred: true` runs `gh run rerun --failed` once. Only `actions: write` | No |
| `nightly-tests-watchdog.yml` | Daily cron `47 7 * * *`, manual (dry run) | `nightly-report.mjs --watchdog`: latest scheduled run not green and no open issue names it → opens/updates the `nightly-tests` issue ("rerun not performed or not reported") | No |
| `nightly.yml` | Scheduled (04:13 UTC) plus manual | Release rehearsal: `npm@latest` loopback publish, Electron round-trip, install smoke, knip, install-load, one `nightly` issue | No public release mutation |
| `publish.yml` | `v*` tag or manual version dispatch | Gate, tag when dispatched, publish npm packages, build Electron, create GitHub Release | Yes |
| `sync-release-version.yml` | Release published or edited, manual | Write release metadata to the site and push `develop` | Site metadata commit |

## Reusable workflows

| Workflow | Called by | Purpose |
|---|---|---|
| `_smoke.yml` | `ci-smoke.yml`, `publish.yml`, `nightly.yml` | Standalone installation smoke: `standalone-install-smoke-linux`, `standalone-install-smoke-windows`, `standalone-install-upgrade-continuity` |
| `_electron-build.yml` | `ci-electron.yml`, `nightly.yml`, `publish.yml` | Six-leg Electron build matrix |

## Dependency graph

```mermaid
flowchart LR
  ci[ci.yml] --> checks[guards + lint + build<br/>+ affected tests]
  nightlyTests[nightly-tests.yml] --> full[full suite]
  nightlyTests -->|red, deferred| rerun[nightly-tests-rerun.yml]
  watchdog[nightly-tests-watchdog.yml] -.-> full
  deploy[deploy-site.yml] --> pages[GitHub Pages]
  native[ci-e2e-electron.yml] --> nativeTests[native Electron E2E]
  ciSmoke[ci-smoke.yml] --> smoke[_smoke.yml]
  publish[publish.yml] --> smoke
  ciElectron[ci-electron.yml] --> electron[_electron-build.yml]
  nightly[nightly.yml] --> electron
  nightly --> smoke
  publish --> electron
  publish --> release[GitHub Release]
  release --> siteredeploy[publish.yml site-redeploy]
  siteredeploy --> sync[sync-release-version.yml dispatch + wait]
  siteredeploy --> deploydispatch[deploy-site.yml dispatch]
```

## Safety boundaries

- `_smoke.yml`, `_electron-build.yml`, `ci-smoke.yml`, `ci-electron.yml`, `ci-e2e-electron.yml`, and `nightly.yml` do not publish to public npm or create a GitHub Release.
- `publish.yml` is the only public release orchestrator.
- `deploy-site.yml` and `sync-release-version.yml` mutate only site deployment or release metadata.
- Current per-file contracts live in `.github/workflows/AGENTS.md`; consult it when a workflow changes.
