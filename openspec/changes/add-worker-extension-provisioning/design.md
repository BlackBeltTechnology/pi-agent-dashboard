# Design

## Context

See proposal.md (Why). This design builds on `add-remote-worker-delegation` (worker daemon, `/ws/worker`, `worker_spawn`, repo cache `<workerHome>/cache/<repoKey>.git`, task worktree `<workerHome>/tasks/<taskId>`, YOLO container, relay, 0600 secret file mounts).

Facts that shape the approach:

- **How pi resolves resources** (pi docs `packages.md`, `settings.md`, `configuration.md`):
  - `packages[]` entries take the forms `npm:`, `git:`/URL, absolute path, relative path (resolved from the settings file's dir) and the object form `{source, extensions|skills|prompts|themes: [...]}` with `!glob`, `+path` and `-path` filters.
  - The top-level arrays `extensions`, `skills` and `prompts` accept the same filters; `-builtin:<name>` disables a built-in extension.
  - npm installs live under `<agent-dir>/npm/node_modules`; git checkouts live under `<agent-dir>/git/<host>/<path>`.
  - Auto-discovered dirs: `<agent-dir>/extensions/`, `<agent-dir>/skills/`, `~/.agents/skills/`, `.pi/extensions/`, `.pi/skills/`, `.agents/skills/` (ancestors up to the repo root).
  - Project resources load only after project trust.
  - Identity: npm by name, git by URL without ref, local by resolved absolute path. A project entry replaces the user entry.
  - Pi auto-installs missing configured packages at startup and checks unpinned npm specs for updates.
- **Observed host** (this machine):
  - About 50 user `packages[]` entries. npm: `pi-web-access`, `context-mode` and others.
  - About 30 absolute paths into `/Users/robson/Project/pi-agent-dashboard/packages/*`, including plugin bridge entry files and the dashboard bridge `packages/extension`.
  - `/Users/robson/Project/pi-flows`, relative `../../Project/pi-marnevall`, and an `/Applications/pi-dashboard.app/...` bridge.
  - `extensions: ["-builtin:mcp"]`; `dashboardPluginBridges` and `_dashboardManagedPackages`, both dual-written by `registerPluginBridge`.
  - `~/.pi/agent/extensions/{pi-dashboard-subagents,pi-rtk-optimizer}` contain only `config.json`; `skill-search` contains code.
  - The agent dir also holds `auth.json`, `mcp-auth.json`, `plugin-credentials.json`, `models.json`, `providers.json`, `mcp.json` and state dirs (`pi-hermes-memory/`, `pi-web-access/`, `web-search-cache/`).
  - `~/.pi/context-mode/` holds session DBs.
- **This repo's project settings:**
  - `packages: [{source: "..", extensions: ["+packages/kb-extension/src/index.ts"]}]`. kb is in-repo; it imports the workspace dep `@blackbelt-technology/pi-dashboard-kb` and uses `node:sqlite` (no native addon).
  - `worktreeInit` (`script`): `pnpm install`, `openspec init`, kb build, `kb index`.
  - kb DB at `.pi/dashboard/kb/index.db`: gitignored, 229 MB plus WAL on this host.
- **Existing seams:**
  - `packages/shared/src/pi-package-resolver.ts` `listPiPackages` (read-only scope walk: string and object `source` forms, npm root, git layout, relative paths; ignores filters and top-level arrays).
  - `packages/server/src/pi/pi-resource-scanner.ts` (skills via pi's resolver), `source-matching.ts` `sourcesMatch`.
  - `spawn-env-contributors.ts` (mechanism union), `process-manager.ts` `applyExtensionConfigNamespaces` (`PI_EXT_<NAME>_<KEY>`).
  - `git-worktree/worktree-init.ts` and `worktree-init-trust.ts` (TOFU by `hookDefHash`); credential detection (`credential-detection` spec); vault delivery (`credential-delivery` spec).
  - The bridge reports `commands_list` (`CommandInfo.path`); pi exposes `sourceInfo` on `getAllTools()` and `getCommands()`.
- **Spike lessons:**
  - Spike S3 (containerized-spawn): pi needs write access to the agent dir and `<cwd>/.pi`; context-mode needs `~/.pi/context-mode/sessions` writable; darwin `better-sqlite3` fails on Linux; offline auto-install fails.
  - Spikes D/E: Linux deps per lockfile; pnpm store hazards.
  - S6: docker `--env-file` leaks; use 0600 file mounts.

## Goals / Non-Goals

**Goals:**
- Same effective resource set in the container as on the host, minus reported exclusions.
- Zero host secrets or extension state in the agent container by default.
- Warm repeat spawns pay only for hashing (≤ 2 s added).

**Non-Goals:**
- Making extensions behave identically when they depend on host services (Apple tools, desktop apps). They are excluded or degrade, and the manifest reports it.
- Live sync of host extension edits into a running task. A new spawn picks them up.
- Server-side Linux builds. All Linux installs happen on the worker.

## Decisions

### D1 — Manifest resolved on the server, delivered as data (durable)

**Context:** the host config is the source of truth and lives only on the server machine. Workers must not read host paths.

**Choice:**
- `extension-manifest-resolver` (server) builds an `ExtensionManifest` from both scopes. It extends `listPiPackages` semantics: entries that do not exist are kept (reported as `unresolvable`), and filters plus the top-level arrays are honored.
- It adds `dashboardPluginBridges` and the auto-discovered dirs, then dedupes with pi's identity rules (`sourcesMatch` for npm and git, realpath for local).
- `worker_spawn` carries the manifest, and the worker executes it. The type lives in `packages/shared/src/extension-manifest.ts`:

```ts
type ExtKind = "npm" | "git" | "local-in-repo" | "local-external" | "dir" | "skill" | "image-provided";
interface ManifestEntry {
  id: string;                 // stable: kind + canonical source
  scope: "project" | "user" | "plugin-bridge" | "auto-dir";
  kind: ExtKind;
  source: string;             // original spec as written
  pin: { version?: string; commit?: string; contentHash?: string };
  filters?: Partial<Record<"extensions" | "skills" | "prompts", string[]>>;
  containsNative: boolean;
  artifactId?: string;        // for shipped content
  containerPath?: string;
  status: "included" | "excluded" | "opted_in";
  reason?: ExclusionReason;   // platform_unsupported | unresolvable | excluded_by_profile | excluded_by_override | secret_detected | registry_unreachable | registry_auth_required | deps_not_initialized | opt_in_requires_operator | install_failed
  required: boolean;
}
interface ExtensionManifest { version: 1; manifestHash: string; entries: ManifestEntry[]; topLevel: { extensions: string[]; skills: string[]; prompts: string[] }; excludedPaths: { path: string; reason: ExclusionReason }[] }
```

**Rejected:**
- (a) Mounting or rsyncing `~/.pi/agent`. Spike S3 shows it breaks on native addons, write locks and offline installs, and it leaks secrets.
- (b) Letting pi in the container install from the raw host settings. Host paths do not exist there, and unpinned npm specs drift.
- (c) A worker-side resolver. The worker cannot see host paths.

### D2 — Delivery per kind, all content-addressed (durable)

```mermaid
flowchart TD
    M["ExtensionManifest entry"] --> K{kind}
    K -->|npm| N["provisioner container: npm install exact pins → ext-cache/npm/&lt;setHash&gt;"]
    K -->|git| G["clone at commit → ext-cache/git/&lt;url&gt;@&lt;commit&gt;"]
    K -->|local-in-repo| R["already in task worktree; deps via worktreeInit in container"]
    K -->|local-external in git repo| X["repo snapshot via repo cache (delta bundle) → ext-cache/src/&lt;repoKey&gt;/&lt;tree&gt; + deps by lockfile hash"]
    K -->|dir / skill / non-git local| T["tar artifact → ext-cache/art/&lt;sha256&gt;"]
    K -->|image-provided| I["skip (image bridge)"]
    N --> S["provisioned set ext-cache/sets/&lt;manifestHash&gt;"]
    G --> S
    X --> S
    T --> S
    S --> C["agent container: ro mounts + generated settings.json"]
```

- **npm.** The pin is the version in the host's installed `package.json` (`<agent-dir>/npm/node_modules/<name>`), or the version spec in the entry when not installed. The worker runs `npm install --prefix <set dir> name@ver...` in a short-lived provisioner container: same image, non-root, network on, no task mounts. The cache key is sha256 over the sorted `name@version` list plus platform, arch and Node ABI. The agent container mounts the set read-only at `<container agent dir>/npm`. Exact pins in the generated settings stop pi's update check and auto-install. Rejected: an npm install inside the agent container, which needs network and tokens in the YOLO container and pays the cost per task.
- **git.** `git clone` + `checkout <commit>` into the cache, mounted read-only at pi's layout path `<container agent dir>/git/<host>/<path>`. Dependencies are installed in the provisioner, as pi does for git packages.
- **local-in-repo.** Classified by realpath containment in the git toplevel of the spawn cwd (the snapshotted tree). No transfer is needed: the worktree carries the code. Dependencies come from D5.
- **local-external.**
  - Group by enclosing git toplevel. One artifact per repo uses the same snapshot technique and the same `repoKey` and delta bundles as `add-remote-worker-delegation`, so the worker's existing repo cache dedupes it.
  - The worker checks out the snapshot tree once into `ext-cache/src/<repoKey>/<treeSha>`, read-only and shared across tasks.
  - Dependencies: `pnpm|npm|yarn` install chosen by lockfile, filtered to the referenced workspace packages, cached by `sha256(lockfile)` plus platform and ABI.
  - Non-git sources (e.g. the `/Applications/...` bridge, `~/.pi/agent/extensions/skill-search`) become a tar of files minus D6 exclusions, keyed by sha256.
  - Rejected: per-package tar, which breaks hoisted monorepo resolution (every `packages/*` entry imports root `node_modules`) and multiplies transfers.
- **dir / skill.** User auto-dirs ship as tar artifacts and mount read-only at the matching container auto-discovery path (`/home/pi/.pi/agent/skills`, `/home/pi/.agents/skills`, `/home/pi/.pi/agent/extensions/<name>`). Project dirs travel in the worktree.
- **image-provided.** `@blackbelt-technology/pi-dashboard-extension` is dropped. The image bridge is launched by the worker (`-e`). Loading both would register the bridge twice under different realpaths.

### D3 — Container settings generated; project file untouched (durable)

**Choice:**
- The worker writes `<container agent dir>/settings.json` (the agent dir is a per-task writable tmp dir; pi needs it writable per Spike S3) from the manifest:
  - included entries with container sources and their original filters;
  - top-level arrays with paths rewritten and `±builtin:` kept;
  - `dashboardPluginBridges` and `_dashboardManagedPackages` rewritten consistently;
  - `defaultProjectTrust: "always"` (the container is the trust boundary, per the YOLO decision);
  - non-resource host keys copied only from an allowlist: `defaultThinkingLevel`, `retry`, `compaction`, `defaultTools`. Model and provider keys are left to credential delivery and the spawn request.
- The worktree's `.pi/settings.json` is never modified. A rewrite would show up in return bundles and could clobber agent edits. A relative project entry resolves inside the worktree. An absolute host path outside the repo resolves through a read-only path-identical mount of its artifact (Spike S3 proved such mounts work).
- `.pi` in the worktree stays writable (Spike S3 needs `settings.json.lock`), as does `~/.pi/context-mode`, which is task-local and empty.

**Rejected:**
- `git update-index --skip-worktree` on a rewritten project file. It hides agent edits.
- Path-identical mounting for everything. It would place host usernames and paths throughout the container and contradicts the contract's "rewritten for the container".

### D4 — Native and platform handling

`containsNative` comes from a scan of the installed tree (`binding.gyp`, `*.node`, `gypfile`). The worker always installs Linux builds, so native code is never copied from the host. The pure-JS offline fallback ships the host's installed package dir (with its `node_modules`) as a tar artifact only when `containsNative` is false. An npm `os` field without linux is excluded before transfer. Install failures become `install_failed` with a log excerpt.

### D5 — In-repo dependencies via `worktreeInit` in the container

The worker runs the trusted (`hookDefHash` recorded in the host's `worktree-init-trust.json`, sent in `worker_spawn`) `script` hook's gate and run inside the task container before pi starts, using the same image and the same timeout (10 min).
- A persistent per-worker package-manager store volume (pnpm store / npm cache) makes warm installs link-only.
- Task containers have default-deny egress (`add-remote-worker-delegation` D15). A hook that needs a package registry works only when the worker's operator listed that host (`--allow-egress`) or the store volume already holds the packages; otherwise it is reported `deps_not_initialized`.
- `NODE_OPTIONS=--max-old-space-size` follows the container memory limit (Spike E OOM).
- An interrupted install wipes the store (Spike E hazard).
- `agent`-type hooks are not run in this change: they need model credentials and recursion. Their entries are reported `deps_not_initialized`.

Rejected: shipping host `node_modules`. They are darwin-native (Spike S3).

### D6 — Secret/state exclusion: deny by default, opt-in only host-side (durable)

**Context:** extension config and state sit next to credentials, and repo content is untrusted.

**Choice:**
- Shipping is limited to package code and resource dirs. The agent dir root is never shipped: the container agent dir is generated.
- Inside shipped trees, a fixed exclusion list applies: names matching `/auth|token|credential|secret/i`, `*.pem`, `*.key`, `.env*`, `*.db`, `*.sqlite*`, `*-wal`, `*-shm`, `mcp.json`, `models.json`, `providers.json`. Plus `.gitignore`d files for git sources.
- Every remaining `*.json`/`*.yaml`/`*.toml`/`*.env`-like config file under 1 MB is scanned with the dashboard credential detection. A hit is omitted (`secret_detected`).
- Known state roots are never in scope unless opted in: `~/.pi/context-mode`, `<agent-dir>/pi-hermes-memory`, `<agent-dir>/pi-web-access`, `<agent-dir>/web-search-cache`, `<agent-dir>/sessions`, `<agent-dir>/projects-memory`.
- Opt-ins live in dashboard preferences: `workerExtensionPolicy[projectRoot|workerId] = { optInPaths: [...], registryTokens: vault refs }`. They are set through the spawn dialog with a confirm naming path and worker.
- `.pi/worker.json` (repo-controlled) can only narrow (`include`/`exclude`/`required`) and request. A request surfaces as `opt_in_requires_operator`.
- Opted-in files are delivered as 0600 file mounts (S6), never as env.
- Registry tokens come from the vault into the provisioner container only.

**Rejected:**
- An allowlist in `.pi/worker.json`: a malicious repo could exfiltrate host memory or MCP tokens to its own worker task.
- Env-file delivery: it leaks through `docker inspect` (S6).

### D7 — kb: rebuild in container, seed from a worker-local cache (durable)

**Context:** kb-extension is in-repo here and may be npm-installed elsewhere. It uses `node:sqlite`, so it has no native build. Its index is gitignored. The host index is 229 MB plus WAL, built against the host checkout (including git scope from the host repo).

**Choice:**
- Rebuild inside the container: the `worktreeInit` `kb index` and kb-extension's cold-start populate on first `kb_search`.
- After a task stops, the worker keeps the task's `index.db` (WAL checkpointed) as a seed at `ext-cache/kb/<repoKey>/<schemaVersion>.db`, newest wins.
- A new task copies the seed into `.pi/dashboard/kb/` before init. kb's mtime and hash change detection then reindexes only changed files. kb's integrity check discarding a mismatched seed falls back to a full rebuild.

**Rejected:**
- Shipping the host index: hundreds of MB per repo over WAN, host-path and host-state coupling, and it may index host-only files.
- Ignoring kb: the user requirement names kb explicitly.

**Cost:** a cold build is bounded by the `worktreeInit` budget. A warm seed costs a copy plus an incremental reindex.

### D8 — Caching and warm path

- `manifestHash = sha256(canonical JSON of included entries {id, pin, filters, containerPath} + imageDigest + piVersion + generator version)`.
- `worker_hello` adds `extensionCache: { artifacts: string[≤512], sets: string[≤64] }`, plus capability `extensionProvisioning: 1`.
- Warm path: when the set exists, the worker mounts the prepared `ext-cache/sets/<manifestHash>` tree (generated settings plus symlink farm to the read-only caches) and starts. Target ≤ 2 s p95.
- Server resolver memo: keyed per source by (realpath, mtime, size) for files; for git sources, by `HEAD` + index mtime + `git status --porcelain` hash. Target ≤ 300 ms p95 when unchanged.
- GC: worker LRU by bytes (default 20 GB) excluding sets referenced by live tasks; server artifact store LRU (default 5 GB) excluding artifacts referenced by live tasks.

### D9 — Verification by bridge provenance

- The bridge sends `resource_provenance {sessionId, tools: sourceInfo[], commands: sourceInfo[]}` once after `session_start` and after reload. It is a top-level message, so older servers ignore it.
- The server maps each `sourceInfo.path` to the manifest entry whose container path contains it. Statuses: `loaded`, `no_evidence` (entry exposes no tools, commands or skills, e.g. hook-only extensions), `missing` (entry known to contribute: kb, or an entry that loaded on the host per the host's own provenance report for the same cwd), `unexpected`.
- The worker attaches pi startup stderr lines (first 4 KB) to `worker_task_status` for diagnosis.

### D10 — One-liners

- Profile file name `.pi/worker.json`, schema version 1; unknown keys are rejected.
- Required default = project-scope entries (the project asked for them; e.g. kb). User-scope failures degrade.
- Artifact route `GET /api/worker/tasks/:taskId/extensions/:artifactId`. It is task-scoped, so the authorization check is the same as for the bundle route. A 404 never reveals existence.
- Preview route `POST /api/worker-tasks/extension-manifest` at tier `control`. Only resolver data is returned, never contents.
- Status phases are additive on `worker_task_status`: `provisioning` with `entries[] {id, state, ms}`.
- Spawn-env contributors: on `remote-worker` the contributor input is filtered by manifest membership, credential detection and host-path rewrite (D6, D3).

## Risks / Trade-offs

- [Pi writes into the read-only `npm` or `git` mount at startup (locks, changelog state)] → Verify in task 1.2. Fallback: an overlay per task (podman `:O`) or a per-task reflink copy of the set.
- [Monorepo external artifact is large (this repo, 276 MB cold)] → It reuses the repo cache and delta bundles: one cold transfer per worker, then KB-sized deltas (S1).
- [Filtered workspace install misses a dependency that a host hoist hid] → Fall back to a full frozen install for that lockfile hash. Cost is recorded in the status.
- [Credential detection false negatives in config files] → Deny-by-name list first, detection second. Docs state "best effort, not a sandbox", the same as `credential-file-guard`.
- [Version drift: host package updated after resolve] → The pin is captured at resolve time and travels in the manifest. The next spawn picks up the new pin.
- [`defaultProjectTrust: "always"` loads repo-declared extensions without a prompt] → Intended: the container is the boundary (YOLO decision), and host secrets are absent by D6.
- [kb seed from a sibling task with different content] → kb hash-gated reindex corrects content. The seed is keyed by schema version so incompatible seeds are never used.
- [Plugin bridges whose server-side plugin is disabled or a different version] → Same as for host spawns. Out of scope.

## Migration Plan

- State migration: none on the host. New worker directories `ext-cache/` are created lazily. New server dir `~/.pi/dashboard/workers/artifacts/` and the preferences key `workerExtensionPolicy` are additive and default empty.
- Compatibility:
  - All protocol additions are optional fields and capabilities.
  - A worker without `extensionProvisioning` gets no manifest (bridge-only, as in `add-remote-worker-delegation`).
  - An older server never sends a manifest.
  - An older bridge never sends `resource_provenance`, so entries show `no_evidence`.
- Rollout behind server setting `workers.extensionProvisioning` (default on once shipped; `off` → bridge-only spawns).
- Rollback: set the flag `off`, or downgrade the server. Workers keep caches, which are harmless and GC-able. No host repo or settings files are ever modified, so there is nothing to revert.

## Seams under test

- `resolveExtensionManifest(cwd, opts)` (new, server). Unit tests over fixture agent dirs and repos. Catches classification, pinning, filters, dedupe, exclusions and secret scanning. Misses real Linux install behavior.
- `generateContainerSettings(manifest, layout)` (new, worker). Golden JSON tests. Catches path rewrite, filter preservation and bridge-key consistency. Misses pi's actual loading.
- `worker-protocol.ts` frame validators (existing seam from change 1). Catch additive-field compatibility.
- HTTP route `GET /api/worker/tasks/:taskId/extensions/:artifactId` (route-level tests). Catch ownership and 404 rules.
- Bridge `resource_provenance` emitter plus server `classifyDrift` (new). Unit tests. Miss hook-only extensions by design.
- Docker E2E on the worker harness (existing `docker/` test harness): real container with kb, an npm package and an external repo package. Catches end-to-end loading. Slow and opt-in.

## Open Questions

- Default GC sizes (20 GB worker, 5 GB server) may be tuned after S6 multi-machine runs. This changes no spec or task.
