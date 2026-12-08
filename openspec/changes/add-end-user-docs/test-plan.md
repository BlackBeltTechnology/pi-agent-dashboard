# Test Plan — add-end-user-docs

Stage: design   Generated: 2026-12-08

No clarifications open. The three doubt-review cycles and the human decision batches pinned every slot: categories, budget caps, harness isolation, CSP scope, and LFS hydration.

Levels (from `tests.levels`): L1 = `packages/*/**/__tests__/*.test.ts` (vitest) · L2 = `qa/tests/*.sh` (process smoke, no UI asserts) · L3 = `tests/e2e/*.spec.ts` (Playwright; the docs spec runs under its own `playwright.docs-site.config.ts`, static `dist/`, no docker harness) · ci = `.github/workflows/ci.yml`.

---

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Registry is validated | decision-table | L1 | automated | registry fixture with two targets both named `session-list` | run the registry validator | throws naming `session-list` as duplicate |
| E2 | Registry is validated | decision-table | L1 | automated | `kind:"component"` target without `testid`; separately `kind:"dialog"` without `openVia` | validate | each case fails naming target + missing field; a `view` without `testid` passes |
| E3 | Registry is validated | EP | L1 | automated | feature with `specs: []`; feature with `specs:["no-such-capability"]` | validate | fails "empty specs" / fails naming `no-such-capability` (no dir under `openspec/specs/`) |
| E4 | Registry is validated | decision-table | L1 | automated | (a) main feature with no MDX page; (b) `src/content/docs/tools/orphan.mdx` with no feature; (c) only `src/content/docs/index.mdx` extra | validate page↔feature bijection | (a) and (b) fail naming the path/id; (c) passes (landing exempt) |
| E5 | Only user-facing features documented | EP | L1 | automated | feature referencing `ws-ping-pong`; another referencing `event-reducer-decomposition` | validate | both fail (denylist hit; `*-decomposition` pattern hit) |
| E6 | Registry is validated (real registry) | EP | L1 | automated | the committed `docs-registry.ts` | validate | passes; exactly 8 categories in order getting-started, sessions, chat, tools, flows, git, openspec-packages, mobile-sharing-settings |
| E7 | Adding a feature extends docs and shots together | state (pure) | L1 | automated | registry + one new main feature with 2 targets × default viewports | `flattenRegistry()` | page list gains its page under its category; target list gains 2 targets × 2 themes × 2 viewports = 8 variants |
| E8 | Docs show the screenshot matching the active theme | decision-table | L1 | automated | built docs where a page uses `<ThemedShot name="nope">`; separately a target missing its `mobile-light` manifest entry | `astro build` | build fails naming page + shot; build fails naming the missing variant |
| E9 | Feature may be text-only | EP | L1 | automated | Desktop app feature with `shots: []` | validate + build | passes; page renders with no `<img>` |
| E10 | Screenshot size stays bounded | BVA | L1 | automated | staged tree: one PNG at exactly the per-image budget, one at budget+1 byte; total exactly at the total budget, then +1 byte | `check-shots.mjs` | at-budget passes; budget+1 fails naming the file; total+1 fails naming the total |
| E11 | LFS pointer is not published as an image | EP | L1 | automated | manifest entry whose file is a 130-byte `version https://git-lfs…` pointer; another whose sha256 differs; a PNG not in the manifest | `check-shots.mjs` | each exits non-zero naming the file |
| E12 | Screenshots are LFS-tracked | EP | L1 | automated | path `packages/docs-site/public/screenshots/desktop-dark/x.png` | `git check-attr filter` | reports `lfs` |
| E13 | Docs pages carry a build-checked CSP | decision-table | L1 | automated | built page with: (a) new inline script not in `csp-inline-allowlist.json`; (b) `<img src="https://evil.example/x.png">`; (c) built `.css` with `url(https://evil.example/f.woff)`; (d) `<a href="https://github.com/…">`; (e) `<link rel="stylesheet" href="https://fonts.googleapis.com/…">` | run `scripts/csp.mjs` | (a) fails naming page + hash; (b),(c) fail naming page/file + URL; (d),(e) pass |
| E14 | Docs pages carry a build-checked CSP | EP | L1 | automated | every page of the real built `dist/` | inspect HTML | CSP meta present and the first child of `<head>` on every page |
| E15 | Local references (MODIFIED Return page) | EP | L1 | automated | built page referencing `/docs/missing.png` | `scripts/csp.mjs` local-ref pass | fails naming the page + ref |
| E16 | Deploy pathspec parity | EP | L1 | automated | `deploy-site.yml` `on.push.paths` + imported `SITE_PATHSPEC` | normalize (`X/**`↔`X/`, `!X/**`↔`:(exclude)X/`) and compare | sets equal; both contain `packages/docs-site/`, the `capture/` exclusion, `.gitattributes` |
| E17 | Deploy pathspec parity | EP | L1 | automated | import `scripts/site-drift-decision.mjs` in a test | import | `SITE_PATHSPEC` returned; process does not exit (CLI guard) |
| E18 | Docs are composed into the artifact under /docs | state (pure, YAML) | L1 | automated | parsed `deploy-site.yml` steps | locate steps | order: checkout (no LFS) → LFS cache restore → `git lfs pull` → … shell copy → docs build → `check-shots.mjs` → copy to `site/dist/docs/` → marker → upload |
| E19 | Landing page stays framework-free | EP | L1 | automated | `site/package.json`; `site/build.mjs` | read | no `dependencies`/`devDependencies`; `build.mjs` references no `packages/docs-site` path |
| E20 | Two runs capture the same targets (anchor logic) | BVA | L1 | automated | fixture manifest offsets `[0, 5m, 2h, 29d]`, `RUN_NOW` = 2026-01-01T10:07:42Z | compute seed mtimes | `RUN_NOW` rounded to 10:07:00Z; mtimes = anchor − offset; seed rejects an offset ≥ 30 days |
| E21 | Docs share the site theme (token map) | EP | L1 | automated | `docs-theme.css` + `packages/client/src/index.css` | parse both | each mapped `--sl-color-*` value under `[data-theme=dark]`/`[light]` equals its source token value |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Theme choice carries from landing page to docs | state-transition | L3 | automated | static `dist/` served; `localStorage['pi-theme']='light'` set before navigation | load `/docs/` | `<html data-theme>` is `light` at `DOMContentLoaded` (pre-paint); no later change to `dark` |
| F2 | Theme choice in docs carries back | state-transition | L3 | automated | docs page, `pi-theme` unset, OS `colorScheme: dark` | select Light, then Auto, in the theme control | `pi-theme` becomes `light`, then `system`; `data-theme` follows |
| F3 | Image swaps with docs theme | state-transition | L3 | automated | page with one `<ThemedShot>`, theme dark | toggle to light | exactly one variant visible: the `-light` `<img>` has non-zero box, the `-dark` one `display:none`; zero JS-attached listeners on the component |
| F4 | ThemedShot viewport variant | EP | L3 | automated | target with both viewports; viewport 390 then 1440 | load page | `currentSrc` resolves to `mobile-*` at 390 and `desktop-*` at 1440 |
| F5 | User browses docs by category | EP | L3 | automated | built docs | open `/docs/` | landing links to 8 categories; sidebar group labels in the fixed order |
| F6 | Feature pages are navigable | BVA | L3 | automated | first, a middle, and last page in sidebar order | open each | first: next link and no prev; middle: both; last: prev and no next; each has ≥1 TOC entry |
| F7 | User searches for a feature | state-convergence | L3 | automated | built docs; request log recording from the search input focus | type a documented feature title | that page is in results; every request after focus is a GET under `/docs/` (pagefind files); none to an API path |
| F8 | Built pages run without CSP violations | fault-observation | L3 | automated | built docs; `securitypolicyviolation` listener + console capture | load page, toggle theme, run a search | zero CSP violation events |
| F9 | Docs visual fidelity to the site palette | visual/subjective | — | manual-only | `/docs/` light + dark next to `pi-dashboard.dev` | human compares | [judgment: docs read as the same product; fonts/colours match — no automatable observable beyond E21] |
| F10 | Non-technical prose quality | subjective | — | manual-only | Getting Started, Your Sessions, Chat & Prompts, Tools pages | one non-technical reader follows the numbered steps | [judgment: reader completes each task without engineering terms — no automatable observable] |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Unreachable target fails the run | fault-injection (abort) | L1 | automated | step runner given a target whose `ready` locator never resolves (fake page) | run target | no image written to staging; coverage row MISSING with reason; run result non-zero |
| X2 | Failed capture keeps the last good screenshots | fault-injection (abort) | L1 | automated | temp `public/screenshots/` + manifest; staged tree with one over-budget PNG | promote step | promote refused; `public/screenshots/` and `shots-manifest.json` byte-identical to before |
| X3 | No real session data (inventory) | decision-table | L1 | automated | store id set {a,b,c} vs manifest {a,b}; then {a,b} vs {a,b,c} | inventory compare | both mismatch directions abort naming the ids; equal sets pass |
| X4 | Capture never touches a shared harness (cwd selection) | fault-injection | L1 | automated | env with `HOST_CWD=/elsewhere`, `PW_E2E_PORT=18000`, `PI_TEST_PORT…` overrides | build the launcher invocation | cwd = absolute `packages/docs-site/capture/.harness/`; port-override vars stripped; teardown targets the same cwd |
| X5 | Capture never touches a shared harness (capacity) | fault-injection | L1 | automated | launcher stub exits non-zero with "insufficient memory" text | run capture orchestration | capture exits non-zero with the launcher message; seed never invoked |
| X6 | No real session data (host `~/.pi`) | fault-observation | L2 | automated | capture run with `HOME` pointing at a temp dir whose `.pi/agent/sessions/` is chmod 000 | `pnpm --filter ./packages/docs-site capture` | run completes (or fails only for a non-`~/.pi` reason); no EACCES on `~/.pi` in the log |
| X7 | Two runs capture the same targets | soak (2 runs) | L2 | automated | clean checkout, docker available | run capture twice | identical sorted image path lists; identical relative-time label text in both `capture/out/coverage.json`; inventory check passes both times |
| X8 | Capture never touches a shared harness (live) | fault-observation | L2 | automated | e2e harness running from the worktree root, one transcript file noted by sha | run capture | e2e harness transcript store unchanged (same file list + shas); e2e harness container still running after capture teardown |
| X9 | Deploy hydrates LFS before publish | fault-injection | ci | automated | `deploy-site.yml` | workflow lint/contract (E18) + a dispatch on a throwaway branch per the deploy dry-run | non-develop ref skips build/deploy (existing scenario holds); on develop, `git lfs pull` runs before `check-shots.mjs` |
| X10 | No real session content in committed artifacts | review | — | manual-only | committed PNGs + fixtures | human spot-check against real session names/paths | [judgment: no real project names, paths, or secrets visible — security-hardening review] |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | Screenshot size stays bounded | threshold | L1 | automated | the committed screenshot tree | per-image ≤ budget (≤ 1 MB cap) and total ≤ budget (≤ 120 MB cap), via `check-shots.mjs` over the real manifest (pointer-tolerant: skipped when the file is an LFS pointer and LFS is not hydrated) | per run |

---

## Coverage summary

- Requirements covered: 9/9 ADDED (end-user-documentation) + 2/2 MODIFIED (marketing-site)
- Scenarios by class: edge 21 · perf 1 · frontend 10 · error 10
- Scenarios by level: L1 27 · L2 3 · L3 8 · ci 1 · — 3
- Scenarios by disposition: automated 39 · manual-only 3

## New infra needed

- `playwright.docs-site.config.ts` (static-dist Playwright project, `testIgnore` entry in root config), modelled on `playwright.mock-site.config.ts`.
- L2 rows X6–X8 need docker on the runner; `qa/tests` has no `cmd` configured, so they are run by the maintainer / ship-change verification, not in CI.
