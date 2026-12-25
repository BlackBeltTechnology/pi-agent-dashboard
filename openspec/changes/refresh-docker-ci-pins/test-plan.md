# Test Plan — refresh-docker-ci-pins

Stage: design   Generated: 2026-12-25

Sources: the `ci-cd-pipeline` ADDED Dependabot requirement (4 scenarios), the
`marketing-site` / `ci-electron-on-demand-build` wording deltas, and design
D2/D4/D5 plus the setup-node v7 risk. No clarification gaps.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | ci-cd-pipeline "Third-party action and base-image updates…" (Missing ecosystem / npm entry / Node major) | decision table | L1 | automated | `.github/dependabot.yml` variants: committed file; no `docker` entry; no `cooldown`; `schedule.interval: daily`; an `npm` entry; no `node` major ignore; no `softprops/action-gh-release` major ignore | Dependabot contract test | committed file passes; each variant fails naming the missing ecosystem/setting or citing the governed-pin rule, the Node 26 line or the release-asset dedupe |
| E2 | same requirement, "Every Dockerfile directory is covered" | EP (covered / uncovered / `.md` look-alike) | L1 | automated | repo file list with `docker/Dockerfile`, `packages/electron/scripts/Dockerfile.build`, a temp `packages/x/Dockerfile`, and `docker/Dockerfile.AGENTS.md` | Dependabot contract test computes Dockerfile dirs from `git ls-files` | committed config covers all real dirs; the temp `packages/x` dir fails naming it; the `.AGENTS.md` file is not treated as a Dockerfile |
| E3 | D2 / version-agnostic nightly mutation | EP over action majors | L1 | automated | `_runtime-asset.yml` with `actions/upload-artifact@v7`, and a fixture rewritten to `@v9` | `nightly-workflow-contract.test.ts` gate-mutation case | the ungated-upload mutation fails for both majors; the live file passes |
| E4 | D4 subagents pin coherence | decision table (equal / Dockerfile differs / workspace differs / no workspace declarer) | L1 | automated | Dockerfile `PI_DASHBOARD_SUBAGENTS_VERSION` + workspace manifests | `verify-release-deps.mjs` new rule | equal → pass; `0.8.1` vs `0.10.0` → failure naming both files; no declarer → pass |
| E5 | setup-node v7 drops the dummy `NODE_AUTH_TOKEN` (publish job) | EP (env pinned / not pinned) | L1 | automated | `publish.yml` `publish` job after task 5.2's decision | `publish-workflow-contract.test.ts` | the chosen setup (explicit `NODE_AUTH_TOKEN` env or none, with OIDC `id-token: write`) is asserted; removing it fails |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | D5 non-PR workflows on new action majors | fault discovery on the real runner | ci | automated | action-major behaviour change (credential file, digest enforcement, Alpine container runtime) | `gh workflow run` of `ci-smoke`, `ci-electron`, `ci-e2e-plugin-lanes`, `ci-gateway-platform`, `nightly-tests`, `nightly`, `ci-e2e-browser` on the branch | every run concludes `success` with no failed-but-continued job |
| X2 | harness pins (gh, jj with sha256, zrok, corepack, subagents 0.10.0) | smoke + producer contract | L3 | automated | new tool binaries and producer in the image | `docker/test-up.sh`, harness smoke, `jj git init` in a temp dir, every L3 spec matching `subagent|tool_execution_update` | image builds with all checksum checks; smoke and every listed spec pass |
| X3 | upstream producer suites actually ran | skip detection | L1 | automated | 0.10.0 changes `subagents:capabilities` so `detectLiveUpstream` skips | vitest JSON reporter over `inproc-contract`, `inproc-child-guards`, `subagent-child.contract` | all pass and the skipped count for those files is 0 |
| X4 | release-only and push/deploy workflows | live post-merge observation | — | manual-only | checkout v7 credential file, download-artifact v8 digest, Pages actions v5/v6 | merge (deploy-site auto-run); next commit-producing `sync-release-version`; next prerelease tag; next `jolteon-runtime` / `site-drift-check` runs | [judgment: runs green and the live site serves the build — needs real release events] |

---

## Coverage summary

- Requirements covered: 4/4 Dependabot scenarios, D2, D4, D5, setup-node v7 risk, harness pins
- Scenarios by class: edge 5 · perf 0 · frontend 0 · error 4
- Scenarios by level: L1 6 · L3 1 · ci 1
- Scenarios by disposition: automated 8 · manual-only 1

## New infra needed

- none
