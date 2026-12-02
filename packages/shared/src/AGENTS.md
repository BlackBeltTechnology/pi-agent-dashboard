# DOX — packages/shared/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `__tests__/codeql-anchor-contract.test.ts` | Static contract on the CodeQL analysis anchor (#E19–#E25). → see `__tests__/codeql-anchor-contract.test.ts.AGENTS.md` |
| `__tests__/codeql-baseline-gates.test.ts` | `operator-authz` reasons cite their bounding gate (#E1–#E16, #E32). → see `__tests__/codeql-baseline-gates.test.ts.AGENTS.md` |
| `__tests__/codeql-workflow-contract.test.ts` | Static contract for `.github/workflows/codeql.yml` (#E1): matrix `actions`/`javascript-typescript`/`python`,… → see `__tests__/codeql-workflow-contract.test.ts.AGENTS.md` |
| `__tests__/config-auto-seed.test.ts` | `autoSeedProjects` loader — default… → see `__tests__/config-auto-seed.test.ts.AGENTS.md` |
| `__tests__/config-pairing.test.ts` | #E1: `pairing.acceptLanRequests` loader… → see `__tests__/config-pairing.test.ts.AGENTS.md` |
| `__tests__/client-build-deps-runtime.test.ts` | Repo-lint (#E6): client `package.json` declares `vite`, `@vitejs/plugin-react`, `@tailwindcss/vite`,… → see `__tests__/client-build-deps-runtime.test.ts.AGENTS.md` |
| `__tests__/ci-vitest-report-artifact.test.ts` | Repo-lint: every vitest job in `ci.yml` uploads its own JSON report `if: always()`. → see `__tests__/ci-vitest-report-artifact.test.ts.AGENTS.md` |
| `__tests__/ci-affected-selection-contract.test.ts` | Parallel `ci.yml` contract (E30). → see `__tests__/ci-affected-selection-contract.test.ts.AGENTS.md` |
| `__tests__/client-no-node-subjects-import.test.ts` | Import guard: client never imports Node-only `forbidden-subjects`/`canonical-subject`. See change: ask-agent-file-access-in-chat. |
| `__tests__/config-pi-trust-mirror.test.ts` | #E21: `piTrustMirror` loader defaults + partial merge → see `__tests__/config-pi-trust-mirror.test.ts.AGENTS.md` |
| `__tests__/credential-encryption-remedy.test.ts` | #E96: every `CREDENTIAL_LOCK_REASONS` entry has a non-empty remedy; `key_missing`/`key_mismatch` name… → see `__tests__/credential-encryption-remedy.test.ts.AGENTS.md` |
| `__tests__/local-native-abi.test.ts` | N1/N2 `preflightLocalNativeAbi` refuse/accept fixtures. → see `__tests__/local-native-abi.test.ts.AGENTS.md` |
| `__tests__/loopback-host.test.ts` | #E25 loopback predicate forms. See change: mirror-dashboard-trust-live-remote. |
| `__tests__/nightly-tests-workflow-contract.test.ts` | Repo-lint for `nightly-tests.yml` (E31). → see `__tests__/nightly-tests-workflow-contract.test.ts.AGENTS.md` |
| `__tests__/pi-trust-mirror.test.ts` | #E1 #E2 #E6 #E7 #E8 #E9: piTrustKey golden vs installed pi store, deny rules, source/choice filter,… → see `__tests__/pi-trust-mirror.test.ts.AGENTS.md` |
| `__tests__/pi-trust-resource-digest.test.ts` | #E15 #E16 #P1 digest equality, fail-closed set, caps, abort, p95 budget → see `__tests__/pi-trust-resource-digest.test.ts.AGENTS.md` |
| `__tests__/pi-trust-resource-golden.test.ts` | #E17 our resource list vs installed pi `trust-manager.js`… → see `__tests__/pi-trust-resource-golden.test.ts.AGENTS.md` |
| `__tests__/project-root.test.ts` | `hasProjectRootMarker`: `.git` dir/file + `.pi` true; plain/missing false. See change: add-access-provisioning. |
| `__tests__/session-ui-path.test.ts` | #E1: plain id with none/diff/editor view; `a/b c` percent-encoded. See change: add-session-ui-deep-links-for-agents. |
| `__tests__/tool-path-resolve.test.ts` | #E24: containment (sibling prefix, equality, probe-free exact hit, fold only when probe says, win32), D6… → see `__tests__/tool-path-resolve.test.ts.AGENTS.md` |
| `__tests__/ship-it-codeql-wiring.test.ts` | Static wiring guard (#E30): `ship-it` step 4.4 lists the CodeQL baseline-diff check; step 4.4b sits between… → see `__tests__/ship-it-codeql-wiring.test.ts.AGENTS.md` |
| `__tests__/test-collection-completeness.test.ts` | Every test-bearing `packages/*` collected by root projects or excluded with a reason (E28). → see `__tests__/test-collection-completeness.test.ts.AGENTS.md` |
| `__tests__/e2e-browser-workflow-contract.test.ts` | Repo-lint contract for `.github/workflows/ci-e2e-browser.yml` (change: stabilize-browser-e2e, #433 part 2). → see `__tests__/e2e-browser-workflow-contract.test.ts.AGENTS.md` |
| `__tests__/e2e-fixme-guard.test.ts` | Repo-lint: conditional `test.fixme` must link an issue; file-level conditional `test.skip` must link an issue or name a spec-running CI job. → see `__tests__/e2e-fixme-guard.test.ts.AGENTS.md` |
| `__tests__/workflow-jobs.ts` | Test helper: line-based GitHub Actions job slicing. Exports `jobIds(yaml)` (2-space keys under column-0… → see `__tests__/workflow-jobs.ts.AGENTS.md` |
| `__tests__/explore-mockup-adoption-wiring.test.ts` | Repo-lint (test-plan W1–W9): `openspec/config.yaml` has exactly `rules.proposal`+`rules.tasks` (one string… → see `__tests__/explore-mockup-adoption-wiring.test.ts.AGENTS.md` |
| `__tests__/ci-publish-imports-workflow-contract.test.ts` | ci.yml post-build publish-imports run contract (X3). → see `__tests__/ci-publish-imports-workflow-contract.test.ts.AGENTS.md` |
| `__tests__/knip-workflow-contract.test.ts` | CI placement contract for the dead-code oracle (test-plan #X1-#X3). → see `__tests__/knip-workflow-contract.test.ts.AGENTS.md` |
| `__tests__/publish-workflow-contract.test.ts` | publish.yml lint. → see |
| `__tests__/nightly-workflow-contract.test.ts` | Nightly safety + job shape. → see `__tests__/nightly-workflow-contract.test.ts.AGENTS.md` |
| `__tests__/real-process-project-guard.test.ts` | Repo-lint for the real-process vitest phase. → see `__tests__/real-process-project-guard.test.ts.AGENTS.md` |
| `__tests__/node-cap-single-source.test.ts` | Repo-lint (#E5): engines-cap arithmetic lives only in `node-version.ts`. → see `__tests__/node-cap-single-source.test.ts.AGENTS.md` |
| `__tests__/smoke-node-matrix.test.ts` | Repo-lint (#E8): `_smoke.yml` `standalone-install-smoke-linux` matrix majors equal the SUPPORTED set… → see `__tests__/smoke-node-matrix.test.ts.AGENTS.md` |
| `__tests__/site-deploy-workflow-contract.test.ts` | Static contracts: deploy-site.yml + sync-release-version.yml triggers/push targets, shell composition, CNAME… → see `__tests__/site-deploy-workflow-contract.test.ts.AGENTS.md`
| `__tests__/site-design-tokens-contract.test.ts` | #E11… → see `__tests__/site-design-tokens-contract.test.ts.AGENTS.md` |
| `__tests__/site-seo-contract.test.ts` | E1–E23 `site/` SEO pins → see `__tests__/site-seo-contract.test.ts.AGENTS.md` |
| `__tests__/spec-collateral-wiring.test.ts` | Repo-lint for spec-collateral wiring (X6, W1–W5). → see `__tests__/spec-collateral-wiring.test.ts.AGENTS.md` |
| `__tests__/state-replay.test.ts` | L1 for the persisted `compaction` → `session_compact` replay arm (change: replay-compaction-boundary, E1–E7 +… → see `__tests__/state-replay.test.ts.AGENTS.md` |
| `__tests__/workflow-token-cache-contract.test.ts` | Repo-lint: workflow token permissions + no release-job cache. → see `__tests__/workflow-token-cache-contract.test.ts.AGENTS.md` |
| `__tests__/config-keeper-log.test.ts` | keeperLog parse boundaries (test-plan… → see `__tests__/config-keeper-log.test.ts.AGENTS.md` |
| `agent-credential-files.ts` | Import-free leaf: `PI_AGENT_SECRET_FILES` (hard block), `PI_AGENT_ASK_READ_FILES`/`_DIRS` (ask on read). → see `agent-credential-files.ts.AGENTS.md` |
| `archive-types.ts` | `ArchiveEntry` interface — OpenSpec archive dir row (name, date, done artifacts). Shared server↔client. |
| `bind-reachability.ts` | Bind-vs-trust reachability: the ONE predicate + well-known-range table, imported by both client and server so… → see `bind-reachability.ts.AGENTS.md` |
| `boot-state.ts` | Exit-intent vocabulary for the server boot record. Exports `ExitIntent`… → see `boot-state.ts.AGENTS.md` |
| `bridge-register.ts` | Shared bridge registration: `findBundledExtension(baseDir)` + `registerBridgeExtension(path)`;… → see `bridge-register.ts.AGENTS.md` |
| `browser-protocol.ts` | Server↔Browser WebSocket message contracts: `ServerToBrowserMessage`/`BrowserToServerMessage` unions + payload types. → see `browser-protocol.ts.AGENTS.md` |
| `canonical-subject.ts` | Access-subject canonical form + containment (moved from server). → see `canonical-subject.ts.AGENTS.md` |
| `card-sections.ts` | Session-card section visibility model: `CARD_SECTION_IDS`, `CardSectionPrefs`, per-plugin block ids, focus-mode profile, `resolveCardSectionVisible`. → see `card-sections.ts.AGENTS.md` |
| `changelog-types.ts` | `ChangelogBullet` / `Release` / `Response` types for parsed CHANGELOG.md responses. See change: pi-update-whats-new-panel. |
| `config.ts` | Dashboard config loader: `loadConfig()`/`ensureConfig()` read `~/.pi/dashboard/config.json` via… → see `config.ts.AGENTS.md` |
| `containment-guard.ts` | `containmentAllows(decision, resolved)`: sync, strict-equality path-bound predicate over the branded… → see `containment-guard.ts.AGENTS.md` |
| `credential-detect.ts` | Detects configured LLM-provider credential. `hasAnyProviderCredential(homeDir?)` OR-merges… → see `credential-detect.ts.AGENTS.md` |
| `credential-encryption.ts` | Import-free leaf. Keychain `CREDENTIAL_KEYCHAIN_SERVICE`/`_ACCOUNT`, `DATA_KEY_FILE_ENV`, `CredentialFileId`,… → see `credential-encryption.ts.AGENTS.md` |
| `cwd-guard.ts` | Plugin cwd guard: `isAllowedCwd`, async `admitCwd`. → see `cwd-guard.ts.AGENTS.md` |
| `dashboard-paths.ts` | Single-source path helpers for dashboard runtime dirs. `getDashboardConfigDir` → `~/.pi/dashboard/`. → see `dashboard-paths.ts.AGENTS.md` |
| `dashboard-starter.ts` | Identifies dashboard launcher. `DashboardStarter` = `Bridge` | `Standalone` | `Electron`. → see `dashboard-starter.ts.AGENTS.md` |
| `diff-types.ts` | Session file-diff API types. `EditOperation`, `FileChangeEvent`, `FileDiffEntry`, `SessionDiffResponse`… → see `diff-types.ts.AGENTS.md` |
| `custom-event-groups.ts` | Browser-safe types + shipped defaults for custom chat row groups. → see `custom-event-groups.ts.AGENTS.md` |
| `custom-event-groups-store.ts` | Node-side store for `~/.pi/dashboard/custom-event-groups.json`. → see `custom-event-groups-store.ts.AGENTS.md` |
| `display-name.ts` | Display-name sanitising… → see `display-name.ts.AGENTS.md` |
| `display-prefs.ts` | `DisplayPrefs` interface gates chat-view chrome (thinking, tool calls per kind, turn separators, debug… → see `display-prefs.ts.AGENTS.md` |
| `doctor-core.ts` | Pure detection core. Types `DoctorCheck` / `DoctorReport` / `DoctorSection` (6:… → see… → see `doctor-core.ts.AGENTS.md` |
| `electron-restart.ts` | `ELECTRON_RESTART_EXIT_CODE` (75) + `restartsViaElectron(env)` (Electron starter +… → see `electron-restart.ts.AGENTS.md` |
| `enabled-models-match.ts` | `enabledModels` matching shared by the bridge extension and the pi settings scope editor:… → see `enabled-models-match.ts.AGENTS.md` |
| `event-forward-declaration.ts` | Contract for plugin forward declarations. Exports `REGISTER_EVENT_FORWARD_CHANNEL`, `BRIDGE_READY_CHANNEL`,… → see `event-forward-declaration.ts.AGENTS.md` |
| `forbidden-subjects.ts` | Never-grantable subjects (moved from server). → see `forbidden-subjects.ts.AGENTS.md` |
| `instance-directory.ts` | `listLocalInstances()` / `resolveInstanceRef()` / `formatInstanceLine()` — enumerates `gateway-*.sock` under… → see `instance-directory.ts.AGENTS.md` |
| `launcher-origin.ts` | Loopback-host-on-configured-port predicate `isLauncherOrigin`. → see `launcher-origin.ts.AGENTS.md` |
| `live-server.ts` | Pure browser-safe live-server SSRF boundary. `validateLiveTarget({host,port,label})` — loopback-only… → see `live-server.ts.AGENTS.md` |
| `preview-origins.ts` | `liveServer.previewOrigins` parse+validate. → see `preview-origins.ts.AGENTS.md` |
| `file-kind.ts` | Pure browser-safe viewer classifier. `fileKind(absPath, sniff?)` → `{ kind, mimeType, viewer, editable }`. → see `file-kind.ts.AGENTS.md` |
| `git-worktree-helpers.ts` | Pure worktree helpers shared by server + client. `slugifyBranch(branch)` → fs-safe slug; `localNameOf(ref)`… → see `git-worktree-helpers.ts.AGENTS.md` |
| `grammar-types.ts` | Wire contract for composer grammar/spell check (client↔server).… → see `grammar-types.ts.AGENTS.md` |
| `heap-flags.ts` | V8 heap flag plumbing (pure strings): `maxOldSpaceFlag`, `buildSessionHeapArgs`, `HEAP_FLAG_MARKER_ENV`. → see `heap-flags.ts.AGENTS.md` |
| `heap-limits.ts` | BROWSER-SAFE V8 heap types, defaults, subagent + server-heap/store-budget coupling guards… → see `heap-limits.ts.AGENTS.md` |
| `host-admission.ts` | Browser-safe host-admission primitives shared by the server gate and the Settings editor.… → see `host-admission.ts.AGENTS.md` |
| `host-port.ts` | Dependency-free `formatHostPort(host,port)` (brackets IPv6) + `normalizeHostKey` (lowercase, strip brackets +… → see `host-port.ts.AGENTS.md` |
| `host-pressure.ts` | Host-pressure thresholds, ONE source of truth. Exports `HOST_PRESSURE_DEGRADED_MS` (35_000),… → see `host-pressure.ts.AGENTS.md` |
| `index.ts` | Barrel re-exports for cumbersome symbols. Re-exports `doctor-core.js`, `node-version.js`, `ViewTarget` type,… → see `index.ts.AGENTS.md` |
| `launch-source-types.ts` | `LaunchSource` discriminated union for Electron server layout. → see `launch-source-types.ts.AGENTS.md` |
| `legacy-managed-dir.ts` | `detectLegacyManagedDir({ homedir? })`. Returns `{present:false}` or `{present:true, path, pkgCount,… → see `legacy-managed-dir.ts.AGENTS.md` |
| `local-credential-proof.ts` | Pure local credential proof primitive: `mintProof`/`parseProof`/`canonicalBinding`/counter-proof/`localDialHost`. → see `local-credential-proof.ts.AGENTS.md` |
| `local-proof-signal.ts` | `LOCAL_PROOF_REQUIRED = "required"` + `HealthLocalProofField`: the additive `/api/health` field. → see `local-proof-signal.ts.AGENTS.md` |
| `loopback-host.ts` | `isLoopbackHost(host)`, `isLoopbackEndpoint(url)`. One loopback predicate (localhost, 127/8, ::1,… → see `loopback-host.ts.AGENTS.md` |
| `md-table-cell.ts` | GFM cell escape. → see `md-table-cell.ts.AGENTS.md` |
| `memory-limits.ts` | BROWSER-SAFE memory-limit types + defaults: `MemoryLimitsConfig`, `MIN_REPLAY_WINDOW` (100), `DEFAULT_MEMORY_L. → see `memory-limits.ts.AGENTS.md` |
| `managed-paths.ts` | Single source of truth for managed install dir `~/.pi-dashboard/`. → see `managed-paths.ts.AGENTS.md` |
| `model-catalogue.ts` | `catalogueRowToModelInfo(row)` maps a `GET /api/models` row to `ModelInfo` (no… → see `model-catalogue.ts.AGENTS.md` |
| `model-id.ts` | First-slash model-id parser. `parseModelId(label)` → `{provider, modelId}`: provider = before first `/`,… → see `model-id.ts.AGENTS.md` |
| `mdns-discovery.ts` | mDNS `_pi-dashboard._tcp` advertise + discover. Identity-derived names `pi-dashboard-<id12>-<port>`, TXT… → see `mdns-discovery.ts.AGENTS.md` |
| `models-json-reader.ts` | ONE shared pure reader for user-authored `~/.pi/agent/models.json`, consumed by BOTH registry paths… → see `models-json-reader.ts.AGENTS.md` |
| `nav-intent.ts` | Navigation-intent wire types + `navIntentRequestFor(view)`. See change: harden-client-sinks. |
| `network-denial-signal.ts` | `NETWORK_NOT_ALLOWED`, `GENERIC_NETWORK_DENIED_HINT`, `HealthNetworkAccessField`: generic 403 body constants… → see `network-denial-signal.ts.AGENTS.md` |
| `node-version.ts` | Single source of Node-version floors (`MIN_SERVER_NODE` 26.0.0, `MIN_PI_SPAWN_NODE` 22.19.0) + predicates… → see `node-version.ts.AGENTS.md` |
| `notify.ts` | `normalizeNotifyLevel(level)` — maps an unrecognized notify level to `"info"`. → see `notify.ts.AGENTS.md` |
| `openspec-activity-detector.ts` | → see `openspec-activity-detector.ts.AGENTS.md` |
| `openspec-dependencies.ts` | → see `openspec-dependencies.ts.AGENTS.md` |
| `openspec-design-evidence.ts` | Local-evidence override for OpenSpec `design` artifact. `evaluateLocalDesignSatisfaction(changeDir, probe)`… → see `openspec-design-evidence.ts.AGENTS.md` |
| `openspec-poller.ts` | Aggregates `openspec list`+`status` into `OpenSpecData`. `pollOpenSpec(cwd)` sync (bridge),… → see… → see `openspec-poller.ts.AGENTS.md` |
| `openspec-specs-evidence.ts` | Local-evidence override for OpenSpec `specs` artifact. `evaluateLocalSpecsSatisfaction(changeDir, probe)` =… → see `openspec-specs-evidence.ts.AGENTS.md` |
| `openspec-status-all.ts` | Pure `status --all` helpers (no fs/spawn; worker-safe). `parseJsonOrNull`, `classifyStatusAll(raw)` →… → see `openspec-status-all.ts.AGENTS.md` |
| `operate-required.ts` | Wire types for the `operate_required` 403: `OperateRemedy`, `OPERATE_REMEDY_ORDER`, `OperateRequiredReason`,… → see `operate-required.ts.AGENTS.md` |
| `pairing-knock-client.ts` | Native LAN-knock client: `ProveFn`, `proveExpected`, `sendKnock`, `knockServerWith`, `knockRequestBody` → see `pairing-knock-client.ts.AGENTS.md` |
| `pairing-knock.ts` | Knock vocabulary shared by server + client: `KNOCK_REFUSALS`, `KnockRefusal`, `PairingProvenance`,… → see `pairing-knock.ts.AGENTS.md` |
| `pairing-refusal.ts` | Pairing-approval 401 wire types (`PairingRefusalBody`, `PAIRING_REMEDY_ORDER`). → see `pairing-refusal.ts.AGENTS.md` |
| `path-containment-guard-name.ts` | `PATH_CONTAINMENT_GUARD_EXT_NAME = "path-containment-guard"`: single spelling for the guard's… → see `path-containment-guard-name.ts.AGENTS.md` |
| `path-containment.ts` | Boundary-correct `isPathInside(parent, child, platform?)` (sibling prefix `/repo-other` is NOT inside… → see `path-containment.ts.AGENTS.md` |
| `pi-agent-settings-lock.ts` | NODE-ONLY pi `settings.json` lock + atomic write (`withPiSettingsLock`, `FsDeps.settingsPath`)… → see `pi-agent-settings-lock.ts.AGENTS.md` |
| `pi-package-resolver.ts` | Walks `~/.pi/agent/settings.json#packages[]` + per-workspace `<cwd>/.pi/settings.json`. → see `pi-package-resolver.ts.AGENTS.md` |
| `pi-settings-keys.ts` | `PI_MANAGED_SETTINGS_KEYS` (`defaultProvider`,`defaultModel`,`defaultThinkingLevel`) — pi `settings.json`… → see `pi-settings-keys.ts.AGENTS.md` |
| `pi-path-compare.ts` | Mirror of pi 1.5 `pathsEqual` (resolve; case-insensitive on win32), injectable path module. → see `pi-path-compare.ts.AGENTS.md` |
| `pi-settings-schema.ts` | Typed key schema of pi `settings.json` (52 keys); `migrateLegacyNotices` = pi replica:… → see `pi-settings-schema.ts.AGENTS.md` |
| `pi-trust-live-query.ts` | Browser-safe wire types for `POST /api/pi-trust/query`. `validatePiTrustQueryBody` (body ≤8 KiB, cwd… → see `pi-trust-live-query.ts.AGENTS.md` |
| `pi-trust-mirror-snapshot.ts` | Snapshot + trust-store readers shared by bridge and server. → see `pi-trust-mirror-snapshot.ts.AGENTS.md` |
| `pi-trust-mirror-types.ts` | Browser-safe types: `MirrorSourceKind`, `MirrorIgnoreReason`, `MirrorWithheldReason`, `MIRROR_REASON_LABELS`,… → see `pi-trust-mirror-types.ts.AGENTS.md` |
| `pi-trust-mirror.ts` | Dashboard-trust → pi mirror shared core. `piTrustKey(path,{home})` = pi's trust-store key (realpath∘resolve,… → see `pi-trust-mirror.ts.AGENTS.md` |
| `pi-trust-resource-digest.ts` | Remote folder proof, Node-only. `trustResourceManifest(cwd,{home,signal})` async walk of pi's trust-requiring… → see `pi-trust-resource-digest.ts.AGENTS.md` |
| `pid-namespace.ts` | `buildPidNamespace(opts)`: single builder of pi pid-namespace report. → see `pid-namespace.ts.AGENTS.md` |
| `plugin-bridge-register.ts` | Dual-write contract. `registerPluginBridge` writes BOTH `dashboardPluginBridges["dashboard-<id>"]` AND… → see `plugin-bridge-register.ts.AGENTS.md` |
| `plugin-route-cwd.ts` | `admitRouteCwdParam(raw, {required, knownCwds, admitOptions})`: plugin-route cwd boundary — shape (non-string… → see `plugin-route-cwd.ts.AGENTS.md` |
| `preview-egress.ts` | → `preview-egress.ts.AGENTS.md` |
| `project-name.ts` | Portable project-name rules + `isPortableProjectName` guard. → see `project-name.ts.AGENTS.md` |
| `project-root.ts` | `hasProjectRootMarker(dir)`: the ONE `.git`/`.pi` project-root test (`.git` dir or worktree file, or `.pi`);… → see `project-root.ts.AGENTS.md` |
| `prompt-answer.ts` | `encodePromptAnswer` (moved from client) + `validateQuestionAnswer`. → see `prompt-answer.ts.AGENTS.md` |
| `protocol.ts` | Extension↔Server WebSocket protocol. `ExtensionToServerMessage` + `ServerToExtensionMessage` unions. → see `protocol.ts.AGENTS.md` |
| `provider-env-catalog.ts` | → see `provider-env-catalog.ts.AGENTS.md` |
| `provider-overrides.ts` | Shared contract of provider Advanced settings… → see `provider-overrides.ts.AGENTS.md` |
| `question-types.ts` | `QuestionRow`/`QuestionDetail`/`BriefStatus`/`QuestionAnswerRequest`/`QuestionsUpdateMessage`. → see `question-types.ts.AGENTS.md` |
| `recovery-timing.ts` | The two cold-start recovery windows in one module so their relation is testable. → see `recovery-timing.ts.AGENTS.md` |
| `redaction.ts` | `REDACTION_PATTERNS_V1`, `REDACTION_VERSION`, `redactSecrets`. → see `redaction.ts.AGENTS.md` |
| `recommended-extensions.ts` | Curated manifest of recommended pi extensions. `RecommendedExtension` (id, source, displayName, status,…). → see `recommended-extensions.ts.AGENTS.md` |
| `remote-credentials.ts` | `stripRemoteCredentials(raw)`: http(s) ⇒ drop all userinfo; other `scheme://user:pass@host` ⇒ drop password,… → see `remote-credentials.ts.AGENTS.md` |
| `renderer-by-ext.ts` | → `renderer-by-ext.ts.AGENTS.md` |
| `rest-api.ts` | REST endpoint request/response types. Sessions, events, spawn, file read/write (`FileWriteRequest` mtime… →… → see `rest-api.ts.AGENTS.md` |
| `role-config-disk.ts` | Node-only `readRoleConfigFromDisk(home?)` + `providersJsonPath`; total — missing/garbled `providers.json` →… → see `role-config-disk.ts.AGENTS.md` |
| `role-name-validation.ts` | Shared role-name trust boundary. `isValidRoleName(name, existing) → {ok, reason?}`: non-empty after trim;… → see `role-name-validation.ts.AGENTS.md` |
| `role-schema.ts` | Pure, `node:fs`-free role-schema core shared by every role read surface (bridge `role-manager.ts`, roles-plugin `/api/roles` route, roles-plugin client). → see `role-schema.ts.AGENTS.md` |
| `rendezvous.ts` | HOME-derived rendezvous record reader; resolves the local endpoint + instance identity without discovery. → see `rendezvous.ts.AGENTS.md` |
| `safe-local-path.ts` | `isSafeLocalPath(raw)`: the ONE same-origin request-path predicate (single leading `/`, no `//`/`\`, no… → see `safe-local-path.ts.AGENTS.md` |
| `sanitize-profiles.ts` | DOMPurify profiles shared by server sanitizers + client `pi-sanitized-html`. → see `sanitize-profiles.ts.AGENTS.md` See change: harden-client-sinks. |
| `secret-patterns.ts` | → see `secret-patterns.ts.AGENTS.md` |
| `semaphore.ts` | Tiny FIFO throttling semaphore. `createSemaphore(max)` → `Semaphore` with `run(fn)` (queue when at cap,… → see `semaphore.ts.AGENTS.md` |
| `server-identity.ts` | Identity-verified dashboard detection over GET /api/health. → see `server-identity.ts.AGENTS.md` |
| `server-launcher.ts` | `launchDashboardServer` — single shared spawn primitive (selected TS loader — native default, jiti opt-in —… → see `server-launcher.ts.AGENTS.md` |
| `server-pinning.ts` | Client-side D8 pinning of the server Ed25519 identity.… → see `server-pinning.ts.AGENTS.md` |
| `server-routes.ts` | Pure route model: `Route`, `classifyRoute`, `normalizeHost`, `groupRoutes`, `findAttachTarget`, `rankRoutes`,… → see `server-routes.ts.AGENTS.md` |
| `session-group-by.ts` | Group-by vocabulary + guards (`GroupByMode`, `LaneId`, `laneCollapseKey`). → see `session-group-by.ts.AGENTS.md` |
| `session-group-path.ts` | Hoisted `inferPlatform`/`pathKey`/`resolveSessionGroupPath` from client session-grouping.ts. → see `session-group-path.ts.AGENTS.md` |
| `session-meta.ts` | Per-session sidecar `.meta.json` schema + IO. Exports `SessionMeta`, `metaPath`, `readSessionMeta`,… → see… → see `session-meta.ts.AGENTS.md` |
| `session-name.ts` | `sanitizeSessionName`. See change: investigate-auto-name-provenance-relabel. |
| `session-ui-path.ts` | `sessionUiPath(id, view?)` → `/session/<encodeURIComponent id>[/diff\|/editor]`… → see `session-ui-path.ts.AGENTS.md` |
| `skill-block-parser.ts` | Single source of truth for pi's `<skill name location>…</skill>` envelope. → see `skill-block-parser.ts.AGENTS.md` |
| `source-matching.ts` | `sourcesMatch` cross-kind matcher. Adds `npm ↔ raw` branch: npm-declared package installed from local path… → see `source-matching.ts.AGENTS.md` |
| `session-meta.ts` | `SessionMeta` sidecar shape + read/write/merge. Adds `originDeviceId?` — origin gates FILESYSTEM READS, so it… → see `session-meta.ts.AGENTS.md` |
| `state-replay.ts` | Synthesizes dashboard `event_forward` messages from persisted pi session entries for post-reconnect chat… → see `state-replay.ts.AGENTS.md` |
| `stats-extractor.ts` | Extracts `StatsData` (tokensIn/out, cost, turnUsage, optional contextUsage) from a `turn_end` event's… → see `stats-extractor.ts.AGENTS.md` |
| `terminal-safe.ts` | `INVISIBLE_OR_SEPARATOR` + `terminalSafe`. → see `terminal-safe.ts.AGENTS.md` |
| `tls-only-token.ts` | TLS-only bridge token marker. Exports `TLS_ONLY_TOKEN_PREFIX="pi_tls_"`, `isTlsOnlyToken`,… → see `tls-only-token.ts.AGENTS.md` |
| `tls-status.ts` | Browser-safe wire types of `/api/health.tls`: `TlsGate`, `TlsSourceStatus`, `TlsCertStatus` (held, notAfter… → see `tls-status.ts.AGENTS.md` |
| `tool-path-resolve.ts` | Shared pi-parity path resolver: `resolveToolPath`, `resolveReadTarget`, `canonicalizeTarget` (realpath… → see `tool-path-resolve.ts.AGENTS.md` |
| `tool-workdir.ts` | → `tool-workdir.ts.AGENTS.md` |
| `trusted-types-mode.ts` | `resolveTrustedTypesMode({env,config,cspMode})` → `{mode,source,warnings}`; `recognizeTrustedTypesMode`. → see `trusted-types-mode.ts.AGENTS.md` |
| `tunnel-concurrency.ts` | Resolves WHICH providers run and in which mode.… → see `tunnel-concurrency.ts.AGENTS.md` |
| `tunnel-provider.ts` | Tunnel ("Gateway") provider abstraction types. Exports `TunnelProvider` interface (`id`, `kind`… → see `tunnel-provider.ts.AGENTS.md` |
| `transcript-request-guard.ts` | Pure `decideTranscriptRequest()` — session id only, path-bearing field refused. → see `transcript-request-guard.ts.AGENTS.md` |
| `__tests__/transcript-request-guard.test.ts` | L1 for the guard (#E13, #E14): own-session allow, foreign-session refusal, every path-bearing field refused… → see `__tests__/transcript-request-guard.test.ts.AGENTS.md` |
| `__tests__/bundle-runtime-contract.test.ts` | Bundle contract: root `dependencies` =… → see `__tests__/bundle-runtime-contract.test.ts.AGENTS.md` |
| `__tests__/bundle-watch-paths.test.ts` | `bundle-watch-paths.mjs` output covers plugins, workspaces, client, bundler (E23). See change: bundle-plugin-third-party-deps. |
| `__tests__/bundled-plugins-complete.test.ts` | bundledPlugins completeness; first-party deps are workspaces; third-party union conflict-free (E13). See change: bundle-plugin-third-party-deps. |
| `__tests__/materialize-plugins-deps.test.ts` | `collectPluginRuntimeDeps` (E1–E8) + `findUnresolvedPluginDeps` (E9–E12). See change: bundle-plugin-third-party-deps. |
| `terminal-types.ts` | Terminal emulator shared types… → see `terminal-types.ts.AGENTS.md` |
| `types.ts` | Core dashboard shared type surface. Exports `DashboardSession`, `DashboardEvent`, `CommandInfo`,…… → see `types.ts.AGENTS.md` |
| `url-policy.ts` | `classifyUrl(raw, origin|null)` → `internal|loopback|external|mailto|blocked`; pure, never throws. → see `url-policy.ts.AGENTS.md` See change: harden-client-sinks. |
| `vault-delivery.ts` | Vault delivery constants shared by hub + bridge (feature flag, marker env, grace clamp, env-name rule). → see `vault-delivery.ts.AGENTS.md` |
| `vault-origin.ts` | Pure `normalizeOrigin(raw)`: SSH / SCP / HTTPS spellings of one repository → `host[:port]/path`; no node… → see `vault-origin.ts.AGENTS.md` |
| `vault-project-key.ts` | `resolveSessionProject`: the vault project key; re-exports `normalizeOrigin` (moved to `vault-origin.ts`). → see `vault-project-key.ts.AGENTS.md` |
| `vertex-regions.ts` | Vertex API-key Project/Region… → see `vertex-regions.ts.AGENTS.md` |
| `worktree-init-hook.ts` | Pure worktree-init hook shape + hash moved from server: `normalizeHook`, `canonicalize`, `hookDefHash`,… → see `worktree-init-hook.ts.AGENTS.md` |
| `ws-message-tiers.ts` | `WS_MESSAGE_TIERS`, `wsMessageTier` (unlisted ⇒ operate), `LIVE_PREVIEW_TIER`, `TERMINAL_TIER`. → see `ws-message-tiers.ts.AGENTS.md` |
| `zrok-env.ts` | Pure `readZrokEnvironment({homedir,fs})` returning `{found, kind: v2\|v1\|null, path, env, reason}`. → see `zrok-env.ts.AGENTS.md` |
| `route-tiers.ts` | `ROUTE_TIERS`, `routeTier(method, pattern)`, `hasRouteTier`… → see `route-tiers.ts.AGENTS.md` |
| `tiers.ts` | `TIERS`, `Tier`, `isTier`, `rank`, `minTier`, `defaultTierForSource`. → see `tiers.ts.AGENTS.md` |
| `usage-totals.ts` | Pure usage summing (seed / JSONL reader / replay agree). → see `usage-totals.ts.AGENTS.md` |
| `__tests__/git-worktree-helpers.budget.test.ts` | Nightly budget lane: #P4 `slugifyBranch` 100 000-dash run < 100 ms. Blocking copy stays in `git-worktree-helpers.test.ts`. See change: migrate-budget-assertions. |
| `__tests__/helpers/old-slugify.ts` | Test helper: `oldSlugify` regex-chain oracle for `slugifyBranch`. Shared by the blocking + budget git-worktree-helpers tests. See change: migrate-budget-assertions. |
| `__tests__/helpers/pi-trust-digest-fixture.ts` | Test helper: `makeDigestRoot()` (realpath tmp root + `home`), `write(file, content, mtime?)`. Shared by the blocking + budget pi-trust-resource-digest tests. See change: migrate-budget-assertions. |
| `__tests__/host-port.budget.test.ts` | Nightly budget lane: `normalizeHostKey` 100 000 trailing dots < 200 ms (ReDoS). See change: migrate-budget-assertions. |
| `__tests__/model-catalogue.budget.test.ts` | Nightly budget lane: #P2 `mergeModelOptions` large-union p95 < 50 ms. See change: migrate-budget-assertions. |
| `__tests__/native-module-abi.budget.test.ts` | Nightly budget lane: P1 stat path p95 < 50 ms, P2 shim-probe path p95 < 250 ms over a 100-entry manifest. See change: migrate-budget-assertions. |
| `__tests__/pi-trust-resource-digest.budget.test.ts` | Nightly budget lane: #P1 digest 200 files / 2 MiB p95 < 200 ms (pi-trust-mirror spec). See change: migrate-budget-assertions. |
| `__tests__/redaction.budget.test.ts` | Nightly budget lane: `redactSecrets` 1 MB adversarial inputs < 200 ms (ReDoS, no blocking copy). See change: migrate-budget-assertions. |
| `__tests__/source-matching.budget.test.ts` | Nightly budget lane: #P5 `sourcesMatch` 100 000-slash run < 100 ms. Blocking copy stays in `source-matching.test.ts`. See change: migrate-budget-assertions. |
| `__tests__/url-policy.budget.test.ts` | Nightly budget lane: `classifyUrl` 100k control-char runs < 500 ms. Blocking copy stays in `url-policy.test.ts`. See change: migrate-budget-assertions. |

- `live-server.ts` + `LiveCapabilityMintResponse` (mint body; tier `1|2|3|4|5|"legacy"`). Change: serve-live-previews-on-capability-origin.
