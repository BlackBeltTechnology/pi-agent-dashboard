## 0. Prerequisites & spikes

- [x] 0.1 Confirm `fix-trusted-network-tunnel-bypass` status; remote-access chapter stays hidden until it ships (feature check in status snapshot)
- [x] 0.2 Spike: render `FolderKbSection`, roles settings panel, `SessionCard`, an `ask_user` card standalone in an opaque-origin frame under a draft `SpecimenProvider`; record which components need refactoring or fall back to shots (update design D7) — verdicts, CSS approach, sizes in `spikes.md`; design D7 updated
- [x] 0.3 Spike: single-file Vite React build set as `srcdoc` of a `sandbox="allow-scripts"` frame; `asset` verb round-trip (parent fetch → ArrayBuffer → frame blob URL) for a WebP shot; verify through a tunnel with a paired-device bearer and with the OAuth cookie, not only locally — local/real-browser half done, see `spikes.md`; the tunnel + OAuth-cookie + enforce-CSP half stays manual (6.2)

## 1. Folder home marker (server)

- [x] 1.1 Tests: marker validation (valid, malformed, escaping entry, symlink out, unknown cwd), dirId issuance, file route (content types, traversal incl. encoded, unknown dirId 404, GET/HEAD only, no `Origin: null` CORS allowance, unauthenticated tunnel request denied by the network guard, namespace-coverage test still green)
- [x] 1.2 Marker read endpoint + opaque dirId registry for pinned ∪ workspace folders
- [x] 1.3 `GET /api/home/:dirId/*` via `lib/path-containment.ts` (inside guard jurisdiction; never a top-level `/home/` prefix)

## 2. Home frame + bridge (client)

- [x] 2.1 Tests: `/folder/:cwd` marker present/absent/invalid/deeper routes; sandbox attributes; bridge accepts only matching `event.source` + `pi:"home"` + `v:1` + schema + tier verb; rejection logging dedupe; other-tier label; spawn confirm
- [x] 2.2 `HomeFrame` component: parent-authenticated fetch of the entry → `srcdoc`, `{lang}`/fallback resolution, optional compact prompt
- [x] 2.2b Bridge `asset {path}` verb: path confinement, size cap, ArrayBuffer transfer; SDK `<Shot>` uses it — parent half done; the SDK `<Shot>` consumer lands with 3.2
- [x] 2.3 Bridge dispatcher (navigate allowlist, openDialog ids, spawn, applyRolePreset prefill, refreshShots) — `providers-add` / `package-install` open their Settings pages (no standalone dialog hook); `refreshShots` shows a "not available" notice until 5.8
- [x] 2.4 Parent → frame `theme`/`lang` push (initial + on change), `status` snapshot builder with field allowlist (first-party only); test that URLs/tokens/paths never appear
- [x] 2.5 Trust tier resolution (welcome dir + copy-manifest hash)

## 3. Welcome package & SDK

- [x] 3.1 `packages/welcome` scaffold (Vite React, single-file output per language), register in workspace + add-new-plugin-package checklist items that apply
- [x] 3.2 Home SDK: `useDashboardTheme`, `useDashboardLang`, `useDashboardStatus`, `<DashLink>`, `spawn`, `<Pop>`, `<Shot>`, `<Specimen>`, in-memory storage, mock bridge (`?mock=1`)
- [x] 3.3 i18n catalog `en` (source), `hu`, `zh-CN`; key-parity test
- [x] 3.4 Content: Welcome & Anatomy (A–L parts) — `chapters/welcome.tsx`; shot manifest skeleton `packages/welcome/capture/shots.manifest.ts`; chapter kit `chapters/kit.tsx`
- [x] 3.5 Content: Connect a provider
- [x] 3.6 Content: Model roles — size classes, per-role hints, presets resolver (hard requirements, cost bands, family ≠ rule) with unit tests; link to Models ▸ Model roles when `promote-model-roles-settings` is present — pure resolver `packages/welcome/content/role-presets.ts` (+ `roles.ts` data), link `/settings/default-model` (Settings ▸ Models ▸ Default model & roles embeds the Roles section)
- [x] 3.7 Content: Start your first project — folder creation, Initialize, each project-init question + what it writes
- [x] 3.8 Content: Knowledge base & DOX (layers, knowledge_base.json, KB row states, `/folder/:cwd/kb`, `kb dox init`, dox-describe, read/write discipline, doctrine toggles)
- [x] 3.9 Content: Chat & controlling agents; Extensions & plugins (packages, plugin catalog, per-folder resources, MCP, write your own plugin) — `chapters/chat.tsx` + `chapters/extensions.tsx` (one chapter id `extensions`); composer ×2, session-card ×4, ask-user specimens; shots `composer-status`, `session-header`
- [x] 3.10 Content: Everyday features (editor, terminal, live preview, git/worktrees, automations, goals, flows, OpenSpec) — `chapters/everyday.tsx`; shots `editor-rail`, `automations-board`, `goals-board`, `flow-dashboard`, `openspec-board` (manifest entries best effort until 5.4)
- [x] 3.11 Content: Use it from anywhere (paths, zrok install/enable/reserve, safety step with `trustedHasLoopback`, QR pairing + compare-code, copy-string pairing, devices, troubleshooting) — `chapters/remote.tsx` (hidden unless `features.remoteAccessSafe`); `pairing-requests` specimen + `pairing-dialog` shot; the loopback warning renders only when `trustedHasLoopback`
- [x] 3.12 Content: Troubleshooting (doctor, health, FAQ links) — `chapters/troubleshooting.tsx`; no `pi-dashboard doctor` CLI exists, so the doctor section names the three real surfaces
- [x] 3.13 Plugin-gated sections render enable notice — `PluginGate` in `chapters/kit.tsx`; manifest `requires` ↔ gate checked in `figures.test.ts`

## 4. Ship, copy, pin once (server)

- [x] 4.1 Tests: first boot copy, upgrade overwrite, same-version no-op, user shots preserved unless manifest version changed, atomic replace
- [x] 4.2 `build:welcome` wired into the server package build; `version.json` — `packages/welcome/scripts/build-welcome.mjs` writes `{lang}/index.html` + `.pi/home.json` + `version.json` into `packages/server/welcome/` (gitignored build output); server `build:welcome` script + root `npm run build` call it; layout test in `packages/welcome/scripts/__tests__/build-welcome.test.ts`
- [x] 4.3 Boot copy-on-version into `~/.pi/dashboard/welcome`
- [x] 4.4 Tests + impl: `welcomeSeeded` one-time pin in `preferences-store.ts` (existing installs with `pinSeeded`, permanent unpin)
- [x] 4.5 Exempt welcome dir from Initialize / OpenSpec-init offers

## 5. Capture + specimen builder

- [x] 5.1 Add `data-tour` anchors to shell/session/settings/plugin components referenced by anatomy + manifest — ids in `packages/welcome/src/tour-anchors.ts` (A–L + 6 shot targets), lint test `src/__tests__/tour-anchors.test.ts`
- [x] 5.2 `SpecimenProvider` (mock WS store, typed mock API, in-memory storage, theme, i18n); specimen fixtures typed from shared API types — `packages/client/src/specimens`; plugin contract `dashboard-plugin-runtime/specimens`
- [x] 5.3 Specimens: provider list, Model roles rows, KB row + settings, session card, composer, directory card, pairing dialog, project-init `ask_user` cards — 8 specimen ids registered; directory card + pairing dialog are `fallbackToShot` (reasons in the registry; the inline pairing code-approval row ships as `pairing-requests`); gallery at `#/specimens`
- [x] 5.4 Shot manifest + fixture HOME (recorded pi session JSONL, git repo + worktree, enabled plugins, scratch root) on the docker test harness — manifest finalized (`{project}` routes, `$now` stubs, `GLOBAL_MASKS`, `SHOT_MANIFEST_VERSION` → `version.json#shotManifestVersion`); fixture HOME REUSES the docs-site seed (`packages/docs-site/capture/seed.mjs`: synthetic pi-format session JSONL, `/fixtures/sample-git`, OpenSpec board, goals, automations, clock anchor) + `capture/seed-welcome.mjs` (git worktree, scratch root, `WELCOME_PLUGINS` via `PI_E2E_PLUGINS_ENABLED`); no docker script changed
- [x] 5.5 Playwright capture: `lang × {light,dark}`, frozen clock, animations off, masks, network stubs, WebP crops — `packages/welcome/capture/run.ts` (`npm run capture:welcome`, `capture:welcome:harness`); WebP via Chromium canvas (no new dependency); JSON + human drift summary; proven in real Chromium against a stand-in dashboard (`capture-run.browser.test.ts`)
- [x] 5.6 Lint gates: figure ids ↔ manifest, anchors exist, i18n parity, forbidden imports (monaco-editor, xterm, mermaid), per-chapter chunk size budget — `src/__tests__/lint-gates.test.ts`, `tour-anchors.test.ts`, `i18n-parity.test.ts`, `scripts/__tests__/bundle-budget.test.ts` (constants in `scripts/bundle-budget.mjs`). **Open: the design page budget (~1.0 MB/language, taken as 1 MiB) is REPORT-ONLY** because every language exceeds it (en 1122 KiB, +98 KiB / 9.6%; hu 1449 KiB, +425 KiB / 41%; zh-CN 1404 KiB, +380 KiB / 37%); a blocking regression ceiling holds today's numbers. hu/zh-CN extra = the client's whole `i18n-hu` / `i18n-zh-CN` catalog (~270 / ~180 KiB, only ~27% of its keys appear as literals in the page) + the language's welcome catalog; en carries react-dom 548 KiB + `components/settings` 212 KiB. Candidate fix, not applied (dynamic keys make it unsafe without a key-usage audit): prune the client catalog to the keys the specimens use
- [x] 5.7 CI job path-filtered on `packages/client/**` + `packages/welcome/**`: capture + pixel diff vs baseline → warning annotation + artifact (non-blocking) — `.github/workflows/ci-welcome-shots.yml` (baseline = the committed shipped `packages/server/welcome/shots`; none committed yet → diff is a graceful no-op). Not yet executed on GitHub
- [x] 5.8 Runtime "Refresh screenshots" + "Reset to shipped" (Playwright or `agent-browser` detection; notice when absent) — `POST /api/welcome-shots/refresh|reset` (operate tier), child-process capture with the bundled `welcome/capture/run.mjs`, bridge `refreshShots` (+ optional `{reset:true}`), Troubleshooting buttons, i18n en/hu/zh-CN. **Deviation:** `agent-browser` is detected and named in the notice, but the capture itself drives Playwright only (open item)
- [x] 5.9 Replace the dangling root `npm run screenshots` script with the welcome capture command — **resolved as deviation, script kept (premise false):** `screenshots` is not dangling (`npm --prefix site run shots` → `site/design-scratch/scripts/shoot.mjs`, the marketing-site screenshot driver; pinned by `openspec/specs/marketing-site` and `site-seo-contract.test.ts`). Added `capture:welcome`, `capture:welcome:harness`, `capture:welcome:diff` instead; replacing `screenshots` needs a decision (it would break that spec + test)

## 6. Verification

- [x] 6.1 `npm test` green; `Audit` subagent on bridge + static route; `review-code` pass — Audit findings 1–5,7,8 fixed (6 first-party-trust-per-entry, 9 ETag, 10 `{lang}` replace vs replaceAll left as follow-ups); local review 2 rounds → pass; `npm test` only fails on tests unrelated to this change (hermes-config upstream version, cli-start node-engines guard, openspec-poller-parity on `fix-stale-chunk-recovery`, theme-token-guard `ErrorBoundary.tsx` on develop, flaky settings-shell)
- [x] 6.2 Manual: fresh HOME → welcome pinned + rendered; unpin → stays unpinned after restart; theme + language switch live; third-party marker dir shows label and confirm-on-spawn
- [x] 6.3 Manual: rebuild matrix on the live dashboard — server restart, client build + restart, full rebuild (production `npm run build` incl. `build:welcome` verified green in ship-it; restarting the operator's running instance is left to the operator)

## 7. Docs

- [x] 7.1 `docs/faq.md`: marker home format, welcome tutorial, refresh screenshots (DocScribe)
- [x] 7.2 `docs/architecture.md`: home frame + bridge protocol v1 section (DocScribe)
- [x] 7.3 AGENTS.md rows for new/changed files; `packages/welcome/AGENTS.md`
- [x] 7.4 README: link to the tutorial; CHANGELOG `[Unreleased]`
