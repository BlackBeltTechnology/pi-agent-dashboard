# Rebuild Matrix — Full Detail

Synthesized from `AGENTS.md` "Build & Restart Workflow" + `docs/faq.md`. This is the long-form reference; the skill SKILL.md has the quick decision tree.

## The three components

```mermaid
flowchart LR
  E["Bridge Extension<br/>src/extension/<br/>runs IN every pi session,<br/>forwards events via WebSocket<br/><b>reload</b>"]
  S["Dashboard Server<br/>src/server/, src/shared/<br/>aggregates events, persists to JSON/.meta<br/>dual WS gateways<br/><b>restart</b>"]
  C["Web Client<br/>src/client/<br/>React + Tailwind UI, subscribes via /ws/browser<br/><b>build (prod) / HMR (dev)</b>"]
  E <-->|WS| S <-->|WS| C
```

Why each has a different rebuild path:
- **Extension** lives in pi sessions, not the server process. Pi must be told to re-`require()` it → `npm run reload`.
- **Server** runs TS directly via Node's native strip-only TypeScript loader. No compile step. Restart picks up source changes.
- **Client** is a Vite-bundled React app served by the server. Dev mode = Vite HMR. Prod mode = pre-built `dist/client/`.

## Per-component recipes

### Bridge extension — `src/extension/`

```bash
npm run reload          # reload all connected pi sessions
npm run reload:check    # type-check first, then reload
```

`reload:check` is the safer default when you're not sure your TS compiles. It runs `node scripts/tsc7.mjs --noEmit` then reloads only if types are clean.

### Server — `src/server/`, `src/shared/`

Server runs TS directly via the native strip-only loader. No build step. Just restart:

```bash
# Graceful restart via API (preserves current dev/prod mode). A bare `curl -X POST .../api/restart` is
# refused (403 local_proof_required) under the strict default; this script mints local proof.
npx tsx .pi/skills/implement/scripts/restart-server.ts

# Force a mode
npx tsx .pi/skills/implement/scripts/restart-server.ts --dev
npx tsx .pi/skills/implement/scripts/restart-server.ts --prod

# Or via the CLI (also sends proof). In a dev checkout `pi-dashboard` on PATH may be an INSTALLED bundle;
# use the checked-out CLI instead: npx tsx packages/server/src/cli.ts restart
pi-dashboard restart              # production
pi-dashboard restart --dev        # dev

# Manual stop + start (fallback if API is broken)
pi-dashboard stop && pi-dashboard start
pi-dashboard stop && pi-dashboard start --dev
```

### Client — `src/client/`

| Mode | Action |
|------|--------|
| Dev (`npm run dev` or `pi-dashboard start --dev`) | Nothing — Vite HMR auto-reloads |
| Prod | `npm run build && npx tsx .pi/skills/implement/scripts/restart-server.ts` |

### After `openspec-apply` finishes — full rebuild

```bash
npm run build
npx tsx .pi/skills/implement/scripts/restart-server.ts
npm run reload
```

Or just run `npx tsx .pi/skills/implement/scripts/full-rebuild.ts` from repo root.

## Mode mechanics

### Check current mode

```bash
curl -s http://localhost:8000/api/health | jq .mode
# Returns "dev" or "production"
```

### Dev mode with production fallback

In `--dev` mode, the server proxies to Vite for HMR. **If Vite is not running, it auto-falls back to serving the pre-built `dist/client/`.** This means `pi-dashboard start --dev` always works — no 502 errors. The fallback is silent; you only notice because HMR stops working.

If client changes don't appear in dev mode → check that Vite is actually running. The dev server should be on a different port (typically 5173).

## Fault-tolerant restart

- `POST /api/restart` waits for the old server to exit, starts a new one, verifies health.
- Body `{"dev": true|false}` switches modes mid-flight.
- `pi-dashboard stop` also sweeps the ports (via `lsof`) but kills only listeners this HOME owns (lock sidecar / health identity). A zombie it cannot attribute is reported; `stop --force` kills it but is DANGEROUS (can hit another HOME's dashboard, Electron server, unrelated services).

### Single restart path (don't bypass)

`pi-dashboard restart` (CLI) probes `isDashboardRunning(port)` and **delegates to `/api/restart`** when the dashboard is up. Only when no dashboard is running does it fall back to local `cmdStop` + `cmdStart`. Why this matters:

- Server broadcasts `server_restarting { reason, quiesceMs }` to every connected pi bridge before exiting.
- Bridges suppress their auto-start spawn step for the quiesce window (5 s for restart, 60 s for shutdown).
- This prevents a race where a bridge auto-starts a new server before the orchestrator can launch the replacement.

**Don't bypass `/api/restart` with manual `kill`** — you'll lose the broadcast and bridges will race.

## Common rebuild mistakes

| Mistake | Fix |
|---------|-----|
| Edited `src/server/` → ran `npm run build` | Server doesn't need build. Just `npx tsx .pi/skills/implement/scripts/restart-server.ts`. |
| Edited `src/extension/` → restarted server | Bridge code lives in pi sessions, not server. Need `npm run reload`. |
| Edited `src/client/` in dev mode → ran `npm run build && restart` | Vite HMR was already reloading it. The build was wasted. |
| Edited the openspec-pipeline trust core (`packages/openspec-pipeline/src/trust-core.ts`, `trust-store.ts`, `trust.ts`) → rebuilt the client, or did nothing | The server imports the trust core as TypeScript source (the package's `./trust-core.js` export), so restart the server. The skills run the CLI from the package's `dist/`, so `trust --request` / `--grant` changes also need `pnpm --filter ./packages/openspec-pipeline build`. Electron main bundles its own copy: rebuild the desktop app to pick it up. |
| Edited `src/shared/` → only restarted server | Shared types may also be imported by extension and client. Reload + rebuild if those import paths are affected. |
| Multi-component change → forgot one component | Use `npx tsx .pi/skills/implement/scripts/full-rebuild.ts` — does all three in correct order. |

## Reference: AGENTS.md Build & Restart Workflow

The canonical short form is in `AGENTS.md` section "Build & Restart Workflow" (lines 498–553). This reference document expands it with the why and the edge cases.
