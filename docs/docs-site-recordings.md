# Docs-site recordings

Public docs show recorded HTML frames + animated walks. No PNGs. Package: `packages/docs-site/`.
See change: add-public-docs-animated-tutorials (design D1–D4, D13, D14).

## Overview

- Registry (`src/docs-registry.ts`) lists targets. Each target → frames.
- Capture manual. Drift check in default vitest lane. Inventory check = report only.
- Frames in Git LFS at `packages/docs-site/frames/**`. `manifest.json` not LFS.
- Frames sit outside `public/`. Astro, Pagefind, `csp.mjs` never parse them.

```mermaid
flowchart LR
  R[REGISTRY] --> P[planCapture]
  P --> H[fresh harness per boot]
  H --> S[seed.mjs profile]
  S --> Rec[recorder.ts]
  Rec --> Sc[scrubFrame]
  Sc --> St[capture/.staging/frames]
  St --> C{check-frames}
  C -->|fail| X[frames/ untouched]
  C -->|pass| Pr[promoteStaged to frames/]
  Pr --> B[astro build]
  B --> CF[copy-frames.mjs]
  CF --> Csp[csp.mjs dist]
```

## Frame format

- Path: `frames/<target>/<viewport>-<theme>-<n>.html`. `n` 1-based. Still `n=1`.
- Helper: `framePath()` in `src/frames-manifest.ts`.
- Shared files: `frames/css/<sha>.css`, `frames/assets/<sha>.<ext>`. Content-addressed.
- Fonts: Inter + JetBrains Mono vendored `frames/assets/fonts/*.woff2`. Sheet `frames/css/fonts.<sha>.css`. Recorder injects same sheet before recording.
- Frame = serialized `<html>`, no active content. Script-free.
- Own CSP meta: `default-src 'none'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:`.
- `<meta name="robots" content="noindex">`. `<body inert>`.
- Embed: `<iframe sandbox="allow-same-origin" tabindex="-1" title="<alt>" loading="lazy">`. No `allow-scripts`.
- `inert` never on iframe. Would drop accessible name.
- No reflow. Iframe laid out at recorded size (desktop 1440×900). Scaled `transform: scale(var(--s))` from `0 0`, wrapper `overflow: hidden`.
- Build emits `@container` scale ladder per capture. Cutouts translate `-crop.x, -crop.y`.
- `public/frame-fit.js` refines `--s` = wrapper width / display width.
- Variants without JS: theme by `:root[data-theme]` + `prefers-color-scheme` fallback. Viewport by `@media (max-width: 767px)`.
- Components: `src/components/Frame.astro` (still/cutout), `Walk.astro` (animated). Both require `alt`. Sizes read only from manifest.
- Search: Starlight bodies carry `data-pagefind-body`. Frame docs skipped. Captions indexed.

## Walk schema + manifest

Walk on `ShotTarget`, `kind: "view"` only:

```ts
walk?: { seed?: SeedProfile; steps: WalkStep[]; outcome: string }
WalkStep = { caption: string; target: Loc; do: Step[] }
```

- Plugin-owned target sets `plugin` = package dir name (`flows-plugin`). Never bare `flows`/`subagents` ids.
- Record-then-act. Per step: wait `target` → record frame + target box → run `do`.
- `do` may end with `waitFor` / `waitForText` / `settle`.
- After last step: record outcome frame, caption = `outcome`. `outcome` required.
- Walks never touch theme control (registry test).
- Manifest `frames/manifest.json` (type `FrameManifest`):
  - `files`: `{ <path>: sha256 }` for every frame, sheet, asset.
  - `targets[name][viewport]` = `ViewportEntry { width, height, crop?, frames[] }`.
  - `FrameEntry { files: { dark, light }, caption?, focus? }`. `focus` = step target box. `crop` = cutout region.
  - `Box { x, y, w, h }` in frame coordinates.
  - `sortFrameManifest()` sorts keys. Identical runs → identical bytes.
- Player `public/walk-player.js`: external `'self'` script. Double-buffers two iframes. Scales pointer + ring by wrapper width / displayWidth. Swaps theme set on `html[data-theme]` change.
- Timing: 2.5 s per step, 4 s outcome, loop. Reduced motion → paused.
- Below 768px: mobile still if present, else scaled desktop frames.
- No JS: first frame + `<ol>` of captions.

## Capture isolation and profiles

- `capture/plan.ts` `planCapture(registry, profiles, only?)` → `Boot[]`.
  - One `profile` boot per seed profile: its still targets (incl. mobile stills of walk targets).
  - One `walk` boot per walk (desktop).
  - Order: profile boots (`profileDefs` order), then walks (registry order).
- `capture/run.mjs` per boot: `test-down` + `test-up` in `capture/.harness/` → `seed.mjs --profile <p>` → plugin-active gate → Playwright recorder (`capture.spec.ts`) → teardown (also on failure).
- Fresh harness = isolation by construction. tmux sessions, sample-git, goals, `preferences.json` never leak.
- Profiles (`SeedProfile`):
  - `default`: 5 fixture sessions, sample-git, board, plugins.
  - `first-run`: no sessions, pins, workspaces. Auth kept. `displayPrefs` seeded. Rewrites `preferences.json`, `/api/restart`. `expectedSessionIds` → empty.
  - `first-run-project`: `first-run` + one created pinned project.
  - `plugin:<pkg>`: only for plugin needing boot-time env faucet (`PI_BROWSER_RELAY_FAKE`, `PI_CHAT_GATEWAY_FAKE`). Own profile → fixtures never leak into `default`.
- Chat walks start new session. Model `faux/faux-1`. Never resume seeded sessions.
- Theme pairs: dashboard pref `system`. Per frame: `page.emulateMedia({ colorScheme: "dark" })` → settle (2 rAF + `settle`) → snapshot → `"light"` → snapshot → restore.
  - Not `data-theme` flip. JS-derived colours (`useThemeContext()`) would stay old.
  - Same app state both themes.
- Plugins: `capture/fixtures/plugins.json` = `{ enable: [{ package, env? }], exclude: { package: reason } }`. Applied by `capture/plugins.mjs`.
  - Faucet env `PI_E2E_PLUGINS_ENABLED` = comma list of manifest ids (`pi-dashboard-plugin.id`). Written to `config.json#plugins` before boot.
  - Plugin inactive after `/api/restart` → container restart once → re-seed.
  - Still inactive → `pluginMissingRows` skips targets, report MISSING, boot exits non-zero.
  - Backend-less plugins (`obs-studio-plugin`, `google-plugin`, `gmail-plugin`, `system-one-plugin`, `apple-tools`) captured in unconfigured/disconnected state.
  - Registry test: every bundled plugin with page/settings claim enabled or excluded. Resolves workspace-present packages only (`make-removal-tree.mjs` safe).
- Recorder (`capture/recorder.ts` `recordFrames`):
  - Bakes input `value`, textarea text, `checked`, `selected` into markup.
  - Canvas → neutral placeholder, unless test id in `safeCanvases` → `<img src="data:…">`.
  - Scrolled elements: children wrapped in `div` translated `-scrollLeft,-scrollTop`, element `overflow: hidden`.
  - Serializes `cssRules` + `adoptedStyleSheets` → `css/<sha>.css`, document order.
  - Resolves `hover`/`pointer`/`prefers-*` `@media` with page `matchMedia`. Width queries stay.
  - Assets → `assets/<sha>.<ext>`. Remote + `blob:` → neutral `data:` placeholder.
  - Strips `<script>`, `<noscript>`, `<iframe>`, `<object>`, `<embed>`, `<base>`, refresh meta, `on*`, `form[action]`, `[formaction]`, `javascript:`. Anchor `href` → `#`. SVG `<use>` inlined.

## Scrub + check-frames rules

`scrubFrame(html, ctx)` in `capture/scrub.ts`. Pure.

| From | To |
|------|----|
| origin + ports | `http://dashboard.local` |
| `/home/pi` | `~` |
| mounted `HOST_CWD` | `~/Projects/<basename>` |
| `/fixtures/<name>` | `~/Projects/<name>` |
| `/tmp/…` | `~/tmp` |
| fixture session ids | `session-N` (fixture order) |
| walk-created ids | `new-session-N` per walk |
| `[[faux:…]]` | removed |
| seeded tokens, proxy key, gateway fakes | `•••` |

`scripts/check-frames.mjs` (`checkFrames({ dir, manifest })`) checks, filesystem only:
- Every manifest file present, not LFS pointer, sha256 match. Unlisted file → error.
- Denylist `DENYLIST`: JWT, `sk-…{20,}`, `ghp_`/`gho_`/`github_pat_`, `AKIA`, `AIza`, `/Users|home|fixtures|tmp/`, `localhost|127.0.0.1|0.0.0.0:<port>`, UUID, `[[faux:`.
- Forbidden elements/attrs (D7). Frame CSP present + script-free. `noindex` present.
- Refs confined to `css/<sha>.css`, `assets/…`, `data:`.
- Budgets `DEFAULT_BUDGETS`: 300 KB/frame, 3 MB/walk, 80 MB tree. Calibrate after first run.
- Empty tree + empty manifest passes.
- At capture, `run.mjs` `secretLeaks` also greps frames for exact run secrets from `capture/out/secrets-N.json` (seeded tokens, `HOST_CWD`). Never committed.
- Runs: before promote; in `deploy-site.yml` after `git lfs pull`, before docs build.
- Promote = `promoteStaged`: check staged tree → copy to `frames/` → GC unreferenced sheets/assets (`gcStaged`). Fail → `frames/` untouched.

## Inventory check

- `scripts/check-inventory.mjs` (via `tsx`). Harvests ids from source:
  - wouter `useRoute("…")` / `<Route path>` in `packages/client/src`.
  - `generated/plugin-registry.tsx` `shell-overlay-route` entries (non-fixture plugins; no API routes, no `demo-plugin`).
  - `*Dialog.tsx` (no tests). Settings section ids. Bundled-plugin pages. Registered slash commands.
- Each id in some target `covers`, or `src/inventory-exclusions.json` (`{ id: reason }`).
- Each normalized `docs/user-features.md` bullet = key in `src/user-features-map.json` (`featureId | { exclude: reason }`).
- Stale keys reported.
- Standalone exit non-zero on gaps. Capture prints report, never fails on it. `deploy-site.yml` runs `continue-on-error`.
- "coverage report" = capture MISSING report `capture/out/coverage.json`. Different thing.

## Drift check (D13)

- `registry-validate` walks every `Loc` (recurses `anyOf`) in targets, `ready`, `setup`/`openVia`/`do`, `cleanup`, walk targets.
- Extracts test-id tokens: `testid`, `within`, `css` `[data-testid=…]`.
- Each token must match `data-testid=` or `testId=` prop value (literal or template prefix) in non-test `packages/*/src/**`.
- Default vitest lane.

## How to add a walk

1. Pick `kind: "view"` target in `src/docs-registry.ts`. Set `walk.seed` (`default` / `first-run` / `first-run-project` / `plugin:<pkg>`).
2. Write `steps`: `caption`, `target` `Loc` (test ids), `do` `Step[]`. End `do` on settled marker.
3. Set `outcome` caption. Plugin-owned → set `plugin` = package dir.
4. Plugin page → add package to `capture/fixtures/plugins.json` `enable` (or `exclude` + reason). Env faucet → `env`.
5. Missing test id → add `data-testid` / `testId` prop in client. Drift check must pass.
6. Run registry tests (vitest). Fix schema/drift errors.
7. `CAPTURE_ONLY=<target> pnpm --filter ./packages/docs-site capture`. Inspect `capture/.staging/frames`.
8. Full `capture` → promotes to `frames/`. Commit frames (LFS) + `manifest.json`.
9. In MDX use `<Walk name="<target>" alt="…" />` (or `<Frame>` for still). `alt` required.
10. `check-frames`, `check-inventory`, docs build.

### `cleanup` (`ShotTarget.cleanup?: Step[]`)

- Type: `packages/docs-site/src/target-types.ts`. Run by `runTarget` (`packages/docs-site/capture/lib.ts`) after successful record (stills + walks).
- Best-effort. Undoes server state target created so later targets of same boot not broken.
- Example: `pipeline-trust-dialog` clicks `pipeline-trust-deny`. Pending pipeline-trust request else re-opens modal on every page, blocks later clicks.
- Cleanup fail → frame kept, target stays ok, one stderr line `capture: cleanup of <target> failed: …`.
- Not run for MISSING target.

## Welcome tutorial stills (`--set welcome`)

Second target set, same pipeline. Owner: `packages/welcome/capture/shots.manifest.ts` (`ShotTarget` + `still`). Not in `REGISTRY`: no page, no HTML frames, no `frames/` change.

- Run: `pnpm --filter ./packages/docs-site capture:welcome` (= `node capture/run.mjs --set welcome`; env `CAPTURE_SET=welcome`).
- Plan: `planCapture` over a pseudo-feature. All entries seed `default` → one boot.
- Recorder: `boot.set === "welcome"` → `recordStill`. Colour-scheme flip, light + dark; password inputs masked; `still.crop` = element screenshot; `still.mock` = `page.route` stubs (`$now` tokens = fixture clock). PNG → WebP in-page (`capture/webp.ts`). Identical light/dark bytes → target fails.
- Stage: `capture/.staging/stills/{light|dark}/{id}.webp`.
- Promote: `promoteStills` → `packages/server/welcome/shots/en` (`CAPTURE_STILLS_OUT`). All ids × themes present, WebP, ≤ 600 KiB, no extras; else dir untouched, exit 1. `CAPTURE_ONLY` never promotes.
- Why not HTML frames in the tutorial: its frame CSP is `default-src 'none'; img-src data: blob:` (no nested frame source), page budget ~1 MB/language.
- Drift: `validateTargetSet` in `docs-registry.test.ts` (test ids, plugin enablement). Anchors/ids: welcome `lint-gates.test.ts`, `shots-shipped.test.ts`.
- Runtime refresh not possible: harness wipes its store, fixture folders exist only there.

## Commands

```bash
pnpm --filter ./packages/docs-site capture                    # all boots, promote
CAPTURE_ONLY=a,b pnpm --filter ./packages/docs-site capture   # narrow plan, stage only, no promote
pnpm --filter ./packages/docs-site capture:welcome            # welcome tutorial WebP stills → packages/server/welcome/shots/en
pnpm --filter ./packages/docs-site check-frames               # frames/ + manifest
pnpm --filter ./packages/docs-site check-inventory            # report; exit 1 on gaps
pnpm --filter ./packages/docs-site build                      # astro build && copy-frames && csp
```

- Build: `astro build` (Pagefind inside) → `copy-frames.mjs dist` (bytes, `frames/` → `dist/frames/`) → `csp.mjs dist`.
- `csp.mjs` resolves refs into `dist/frames/`. Never parses frame `.html`/`.css`.
- Deploy: `git lfs pull --include "packages/docs-site/frames/**"` → `check-frames` → build.
- `.gitattributes`: LFS on `packages/docs-site/frames/**`. Manifest excluded.

## Pitfalls

- Docker image rebuild per boot. Keep `.dockerignore` excluding `packages/docs-site/*` (except `package.json`). Else every docs edit re-runs ~4 min image build per boot.
- Unhydrated LFS checkout → frames are pointer text. `check-frames` fails loudly (by design). Run `git lfs pull` first.
- Never put frames under `public/`. Pointer files would hit Astro/Pagefind/`csp.mjs`.
- Theme control banned in walks. Theme comes only from `colorScheme` emulation.
- `CAPTURE_ONLY` never promotes. Full run needed to update `frames/`.
- Plugin inactive after restart → targets skipped + MISSING. Check `plugins.json` + env faucet.
- Container ports/paths in frame → denylist fail. Fix in `scrubFrame`, not the denylist.
- Mobile = still frames only. Walks desktop only.
