# Open Design × pi-agent-dashboard Integration — Research Dossier

> Status: **research / pre-planning**. No implementation. Nothing installed or run.
> Goal: find best way to integrate [Open Design](https://github.com/nexu-io/open-design), with install managed by the dashboard and dashboard credentials reused.
> Date: 2026-12-25.
> Examined: Open Design v0.27.4, commit `d135716`.
> Facts marked **verified** confirmed by reading source. Facts marked **unverified** not run or executed.

---

## 1. TL;DR / Decision State

- **User direction:** C (design systems) and D (managed dashboard plugin) sensible. A (MCP) maybe as start. Install management must be done by pi-dashboard.
- **Recommendation:** run Open Design as external product. Do not vendor. Credentials: dashboard model proxy key + separate pi config dir. Not copied keys.
- **Install:** plugin-managed official desktop release looks best fit. Hinges on packaged daemon running without its window (**unverified**).
- **Gating:** no go-ahead yet for feasibility spike. No OpenSpec change created.

---

## 2. What It Is

- Local-first design product. Detects installed coding-agent CLI. Runs design skills + design systems. Streams artifacts to sandboxed preview.
- License: Apache-2.0. Some bundled skills/templates keep own LICENSE.
- Repository: `private` pnpm monorepo. Node ~24, pnpm 10.33.x. Shallow clone >500 MB.
- Apps: `daemon`, `web`, `desktop`, `packaged`, `closure`.
- Default Docker port: `7456`.
- MCP: stdio server `od mcp`.
  - Tools (`apps/daemon/src/mcp.ts`, **verified**): `collect_brief`, `confirm_brief`, `list_projects`, `create_project`, `delete_project`, `get_artifact`, `create_artifact`, `get_file`, `write_file`, `delete_file`, `search_files`, `list_files`, `list_skills`, `list_plugins`, `list_agents`, `start_run`, `get_run`, `cancel_run` (plus additional project/context/login tools).
- `start_run` spawns Open Design's own agent. Returns `runId`. Poll `get_run`.
- pi is a native runtime: `apps/daemon/src/runtimes/defs/pi.ts`. Runs `pi --mode rpc`. Prompt over stdin.

### Design systems

- 151 packages per `design-systems/README.md` (152 dirs with `manifest.json` counted on disk).
- Each package at least `manifest.json` + `DESIGN.md` + `tokens.css`.
- Many modelled on real brands (e.g. `linear-app`).

---

## 3. Options Table

| Option | What | Effort / risk | Verdict |
|---|---|---|---|
| **A — MCP server** | Config only; start/trial. `pi mcp add open-design -l --env OD_DATA_DIR=<dir> -- <command> <args…>`; command copied from Open Design Settings → MCP server plus any other env in that snippet. Undo: `pi mcp remove open-design -l`. | Low | Start / trial. |
| **B — UI in dashboard canvas** | Likely works on own-origin preview tier (1/3). Path preview tier 5/legacy often breaks absolute asset paths (**unverified**). See `packages/extension/.pi/skills/canvas-webapp/SKILL.md`. | Medium | Test in spike. |
| **C — Import design systems into `packages/mockup-loop`** | Today 5 presets: `shadcn`, `mui`, `material-3`, `fluent-2`, `apple-hig`. Small adapter; load from local Open Design folder or managed install, not copied in. Keep attribution; check licences. | Small | Sensible. |
| **D — Dashboard plugin** | Install, update, start/stop, health, proxy key, MCP registration, canvas button. | Larger | Sensible; main goal. |
| **E — Vendor / fork** | Copy product into repo. | Huge | Rejected. Size, own daemon/db/agent runtimes. |

---

## 4. Credential Routes

### Route 1 — Shared pi config (trial only)

- Open Design spawned pi reads same `~/.pi/agent/auth.json` dashboard writes.
- Zero config.
- Loads all global pi packages, including dashboard bridge. Runs probably appear as dashboard sessions (**unverified**).
- Open Design auto-approves pi extension dialogs (confirm → `true`, select → first option; `docs/agent-adapters.md` §5.10).
- Only for trial.

### Route 2 — Model proxy + separate pi config (recommended for plugin)

- `PI_CODING_AGENT_DIR` → own folder whose only provider is dashboard `http://127.0.0.1:8000/v1`, bearer `pi-proxy-…`.
- Key passed via env by plugin.
- Open Design allowlists `PI_BIN` and `PI_CODING_AGENT_DIR` for pi (`apps/daemon/src/app-config.ts` `AGENT_CLI_ENV_KEYS`, **verified**).
- Proxy endpoints: `GET /v1/models`, `POST /v1/chat/completions`, `POST /v1/messages`.
- Auth gate accepts only `Authorization: Bearer pi-proxy-*` (`packages/server/src/model-proxy/auth-gate.ts`, **verified**). Clients sending only `x-api-key` get rejected. Prefer OpenAI chat-completions shape.
- Keys: sha256 stored, revocable, optional expiry, scopes `models:list` / `chat` / `messages` / `all`. Managed at `/api/model-proxy/api-keys`.
- No per-model or spend limit found.
- Default 4 concurrent streams per key (`perKeyConcurrentStreams`), 16 server-wide.
- Not a sandbox: pi runs as same user, can read `auth.json` from disk.

### Route 3 — Open Design BYOK (`byok-opencode`)

- `baseUrl` dashboard `/v1`, protocol `openai`, key `pi-proxy-…`.
- Loopback base URLs allowed by `validateBaseUrlResolved` (`apps/daemon/src/connectionTest.ts`, **verified**).
- Requires OpenCode executable.
- See `docs/headless-byok.md`.

### Route 4 — Copy keys

- Rejected. Stale copies. Can break OAuth refresh.

### Notes

- Check provider terms before using OAuth subscription through another product.
- Open Design sandbox mode (`sandbox-mode.ts`) rewrites `HOME` (**verified**: `env.HOME = roots.agentHomeDir`). Route 1 would lose `~/.pi/agent` inside sandbox.

```mermaid
flowchart LR
    P[Dashboard plugin] -->|starts, proxy key in env| OD[Open Design daemon]
    OD -->|PI_CODING_AGENT_DIR = own folder| PI[pi]
    PI -->|Bearer pi-proxy-…| PR[Dashboard /v1 proxy]
    PR -->|real credentials stay here| PROV[Providers]
```

---

## 5. Install Management

- **Docker via managed services** (`docs/managed-services.md`):
  - Image `ghcr.io/nexu-io/od` has amd64 + arm64.
  - Runtime stage installs only `tini`, `poppler-utils`, `bash`, `git` (`deploy/Dockerfile`, **verified**). No pi, no OpenCode. No agent runs as shipped.
  - Managed services deliver OCI secrets as file paths `/run/secrets/<name>`. Open Design reads `OD_API_TOKEN` as env value. Mismatch.
- **npm/npx native recipe:** impossible. `@open-design/daemon` is private and 404 on npm.
- **Official desktop release:** best fit.
  - v0.27.4 assets: mac-arm64 dmg 432 MB, mac-x64 dmg 452 MB, win-x64 setup.exe 466 MB. SHA-256 published.
  - No Linux asset in latest release.
  - Pattern: `packages/obs-studio-plugin` (`core/detect`, install, provision, launch, stop, doctor).
- **Source build:** Node 24 + pnpm 10.33. Fallback. Also Linux path.

---

## 6. Gotchas

- `/usr/bin/od` on macOS/WSL is octal dump. Use full command from Settings.
- `od mcp install pi` prints snippet only, writes nothing (`mcp-agent-install.ts` `kind: 'manual'`, **verified**), though README lists pi as supported.
- README "Security model" note says "Read-only by default"; MCP server still exposes `write_file` / `delete_file` / `delete_project` (**verified**). Treat as write-capable.
- `start_run` = nested agent, separate token cost, no chat context. Small edits: `write_file` / `create_artifact` from current session.
- Telemetry: product analytics on by default, opt-out. Safety/reliability telemetry always on in builds configured with a destination (`PRIVACY.md`, **verified**).
- Daemon binds `127.0.0.1` by default. Docker sets `OD_BIND_HOST=0.0.0.0` with loopback port publish.

---

## 7. Proposed Sequence

1. **Trial:** A + route 1. Manual desktop install. One real design task.
2. **Feasibility spike:** isolated data folder + temporary proxy key.
   - Packaged daemon headless?
   - Route 2 end to end?
   - UI in canvas?
3. **OpenSpec change `add-open-design-plugin`** (D).
4. **OpenSpec change `add-open-design-systems`** (C). Also accepts plain folder so independent of D.

Names proposed, not created.

---

## 8. Open Questions

- Packaged daemon without window? Main risk. If no: launch full desktop app or build from source.
- UI works in canvas preview, incl. origin checks (`OD_ALLOWED_ORIGINS`)?
- Route 2 end to end: tool calls, images, thinking through proxy?
- Do route 1 runs register as dashboard sessions?
- Linux install path?
- Licence review for chosen design systems?
- Update policy (upstream moves fast)?

---

## 9. Sources

Upstream:

- https://github.com/nexu-io/open-design (v0.27.4, commit `d135716`).
  - `README.md`
  - `PRIVACY.md`
  - `docs/agent-adapters.md`
  - `docs/headless-byok.md`
  - `deploy/Dockerfile`
  - `deploy/docker-compose.yml`
  - `design-systems/README.md`
  - `apps/daemon/src/mcp.ts`
  - `apps/daemon/src/mcp-agent-install.ts`
  - `apps/daemon/src/mcp-install-info.ts`
  - `apps/daemon/src/app-config.ts`
  - `apps/daemon/src/sandbox-mode.ts`
  - `apps/daemon/src/connectionTest.ts`
  - `apps/daemon/src/runtimes/defs/pi.ts`
  - `apps/daemon/src/runtimes/env.ts`
  - `apps/daemon/src/runtimes/byok-opencode.ts`

Local:

- `docs/architecture.md` § Model Proxy
- `docs/managed-services.md`
- `packages/server/src/model-proxy/`
- `packages/mockup-loop/README.md`
- `packages/obs-studio-plugin/`
- `packages/extension/.pi/skills/canvas-webapp/SKILL.md`
