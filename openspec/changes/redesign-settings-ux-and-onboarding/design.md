# Design: redesign Settings, card settings, editors and first-run setup (+ mock player)

## Follow the mocks (always)

The mocks in `mockups/` are the source of truth for every screen, flow, label, order,
state and behaviour; `mockups/ui-plan.md` records their rules (IA §2, feature map §3,
save contract §4, editors §5, setup flow §6, security easing §7, states §8, style lock
§10). When code, spec text and a mock disagree, the mock wins; a deviation needs the
user's explicit approval first, never a silent choice. Every task is verified against
its mock in the running mock site before it is ticked. For the mock player (Part B) the
reference is `spike/spike.patch`.

Order of work: Part B first (the review tool the settings work is checked in), then
Part A page by page.

# Part A — Settings redesign (main goal)

## A0 — Current code (cited)

- One 4196-line component holds every page: `SettingsPanel`
  `packages/client/src/components/settings/SettingsPanel.tsx:628`; rail groups built
  inline as `navGroups` `:1360`, rendered `:1528`; page-id aliases `SETTINGS_PAGE_ALIASES`
  `:553`, resolved `:614`; Save bar `data-testid="settings-save-bar"` `:2977` with per-page
  entries `:2986-2992`; plugin promotions `resolveSettingsPromotions`
  (`packages/client/src/lib/settings-promotions.js`, imported `:79`).
- Routes: `/settings/:page?/:sub?` `packages/client/src/App.tsx:585`, folder settings
  `/folder/:encodedCwd/settings/:page?` `packages/client/src/App.tsx:600` (today) and
  `packages/client/src/components/shell/ShellContent.tsx:144`.
- Folder settings are a separate surface: `packages/client/src/components/DirectorySettings/`
  (`DirectorySettings.tsx`, `InstructionsPage.tsx`, `CardSectionsPage.tsx`, `PackagesPage.tsx`).
- Onboarding: `LandingPage` `packages/client/src/components/shell/LandingPage.tsx:314`.
- Model names: `toRow` `packages/server/src/routes/models-introspection-routes.ts:51` and
  `catalogueRowToModelInfo` `packages/shared/src/model-catalogue.ts:44` drop `name`.

## A1 — Split by page, one shell

`SettingsPanel.tsx` becomes a shell (rail, header, search, Save bar) plus
one module per page under `components/settings/pages/`. Pages compose only the shared
parts the mocks use (`mockups/_locate/settings-next.tsx`: `Row`, `HelpTip`, `Section`,
`ItemRow`, `OverflowMenu`, `OptionCard`, `PageHeader`, `Advanced`, `Segmented`) promoted
into the client and the runtime field kit (`dashboard-plugin-runtime`, unchanged API).
No new design tokens. `data-testid`s, config keys and keyboard shortcuts are kept.

## A2 — Information architecture and routes

Rail groups in this order: Models, Extend, Workspace, Security & access, System, then
the collapsible Add-on settings group (A–Z). Page homes follow ui-plan §3 exactly. Every
old page id stays valid through `SETTINGS_PAGE_ALIASES` (redirect, never dropped). Settings is
global only (no scope switch or picker). Folder settings = a separate surface at
`/folder/:cwd/settings/:page?/:sub?`, built from the same page modules, titled with the
folder's full name and listing only the folder pages (Add-ons, Library, Session cards,
Agent instructions, Folder access); the DirectorySettings surface becomes those pages. It
opens from the first item of the folder-cog menu (`FolderActionsMenu`, item
`directory-settings` relabelled "Folder settings"; "Remove from sidebar" last). Group
sessions by, Unpin, Project setup, Refresh folder and Index now move into Folder settings;
Group sessions by goes to Folder settings › Session cards; Unpin, Project setup,
Refresh folder and Index now await a placement mock approved before build (task 16.3). Settings opens on the last page used and
renders the shell before data arrives (skeletons, not a full-panel loading line).

## A3 — Search

The rail search box (combobox) searches one index merged at runtime: a static part built
from the built-in page registry (page titles, row labels, HelpTip text, keywords, config
keys, the Get started steps) plus the runtime list of add-on settings pages (`/api/plugins`).
Results replace the page list in the rail, grouped by page; the open page stays. Enter /
click navigates and pulses the field; field-level jumps (and opening an Advanced block)
need new scroll targets beyond today's section allowlist (`SCROLL_TARGET_RE`,
`packages/client/src/components/settings/SettingsPanel.tsx:626`). `/` and ⌘K focus it.
Esc keeps the existing shortcut: with text it clears the box; in an empty box it closes
Settings (url-routing).

## A4 — Save contract

One draft store for the whole shell: rows write to the draft; the Save bar shows
dirty / saved / needs-restart; each rail item shows a dirty dot; entity actions call
their APIs at once; Remove / Unpair / Uninstall confirm (#1216). Editors (pi JSON, Agent
instructions, service JSON) register as draft sources; invalid JSON blocks Save. Exceptions
that apply at once (no draft): Session cards and Group sessions by. Dirty attribution uses
`CONFIG_FIELD_PAGE` (`SettingsPanel.tsx:354`) re-pointed to the new page ids, with `auth`
resolved per field. The pi page sends ONE request per Save: a raw write of the JSON when
the JSON tab is dirty (it already contains Form edits), else the typed PATCH.

## A5 — First-run setup

The setup steps render on the start page (`LandingPage`,
`packages/client/src/components/shell/LandingPage.tsx:314`), under today's greeting,
inside the full dashboard; `/setup` deep-links there. Step state is DERIVED live; nothing
new is persisted:

| Step | Done when |
|---|---|
| Welcome | never "done", not counted; Continue writes only a preset different from the current config (an upgraded install is never rewritten) |
| Connect a model | a provider has a stored credential and its model list loads (re-tested on load; `provider-health-cache.ts` is in-memory only, a speed-up) |
| Default model | `defaultModel` is set and resolves |
| Project folder | at least one folder is pinned or in a workspace: the user chooses a folder and adds it as a working folder; no access grant is created (pi asks through the normal prompt later) |
| Pair your phone | optional; never counted; renders the Devices › Pair a device view (W1); "From anywhere" pairs through the tunnel link, else "Pair later" (W2) |
| Ready | summary; ticks Project folder when a folder is pinned or in a workspace |

"Skip setup" hides it for the current visit only. Setup opens at Welcome when no counted step is done, else at the first counted step not
done (Welcome is never "done"; a preset that changes `bindHost` offers "Restart now" before
Pair your phone; "From anywhere" without sign-in leaves the tunnel off). Setup is finished when Connect a model,
Default model and Project folder are done; nothing is stored (Pair later and Skip are not
remembered). Settings shows "Get started k of 3" until finished and opens the start page at the next step. "Other provider" opens the same Add
provider dialog as Models › Providers.

## A6 — Security easing (all protections kept)

Mostly UI over existing endpoints, with these named server / protocol changes:

- Lockout: `/api/health` adds `localProof: "expired"` when a presented local-proof cookie
  has expired (today it only reports `"required"`,
  `packages/server/src/routes/system-routes.ts:1279`; expired and missing both read
  `null` in `packages/server/src/auth/local-proof.ts:96-98`). The screen polls every 2 s
  and, for the different-browser case, says: "Opened in another browser? Run the command, then
  paste the one-time link it prints into this browser." (no link or token shown by the UI).
- Trust presets write only existing keys together on Save: `bindHost`,
  `network.trustMode`, `tunnel.enabled`, `hostGate.mode`, sign-in via the existing auth
  keys; never `allowedHosts` (host-admission admits loopback, IP literals, `*.local` and
  live tunnel hosts; operator entries are preserved). `PI_DASHBOARD_HOST_GATE` wins and
  shows "Set by environment". No new tunnel rule: only the "Anywhere" preset's Save
  requires sign-in first ("Set up sign-in first"); existing tunnels are unchanged.
- One filesystem access prompt per project root and action: the pending-grant registry
  groups filesystem denials by (project root, action) for display (today
  `(plane, action, subject)`, `packages/server/src/access/pending-grant-registry.ts:203`);
  the prompt lists every joined subject; per-denial verdicts and deny memory
  stay; grants still come only from prompts.
- Sudo: the credential response message gains an optional per-answer remember window
  (never above the operator's `cacheMinutes`, max 60), browser → server → bridge.
- "Trust this folder" is off on every dialog open; the `sources.pinned` switch shows its
  real value as "Trust folders added without a dialog". No default changes.
- The init-hook prompt appears only when a hook exists.
- Folder settings renders the folder-menu `maintenance` contributions (Refresh folder,
  KB Index now) as buttons through the unchanged contribution API; its refresh request
  goes to the server, so it works with no sidebar section mounted.

## A7 — Model names before the first session

`RegistryModel` (`packages/server/src/routes/models-introspection-routes.ts:18-32`) and
`CatalogueModelRow` (`packages/shared/src/model-catalogue.ts:21-30`) gain `name`; `toRow`
(`:51`) and `catalogueRowToModelInfo` (`:44`) pass it through; the closed `ModelSelector`
shows the name with `provider/id` as its tooltip. Verified on a fresh install with no
session ever started.

## A8 — Risks

- The split of a 4196-line component is the largest risk: move one page at a time behind
  the existing tests; `code-simplification` after each page.
- Moving controls breaks muscle memory: aliases redirect old ids, and search finds every
  control.
- Restart moves to System › Server and keeps `settings-restart-button`,
  `settings-restart-pending-dot` and `data-restart-pending` (asserted by
  `tests/e2e/bind-reachability-advisory.spec.ts`).
- Security wording changes touch reviewed prompts: `security-hardening` review per prompt.

# Part B — Mock site player (review tooling)

### B0 — Current behaviour (cited)

- Every scripted pane mounts its iframe when scrolled near and autoplays:
  `PaneFrame` `packages/mockup-loop/site/Site.tsx:310`, near-mount observer `:325`,
  shell posts `mkHidden` / `mkPause:false` on ready `:343-344`, off-screen hold observer `:366`.
- Scripts loop forever unless `loop: false`: `packages/mockup-loop/site/pane-runtime.ts:187`, gate `loop` `:196`.
- Step controls are Pause + ◀ / ▶ (`stepBy`, `packages/mockup-loop/site/Site.tsx:375`, markup `:391-392`)
  over `StepGate.step(dir)` (`packages/mockup-loop/site/step-gate.ts:110`).
- Locate renders one `LocateView` per kind (desktop + phone):
  `packages/mockup-loop/site/Site.tsx:618`, `:447`; reduced motion renders one pane per
  step (`:466`), and `ScriptStrip` (`:162`) does the same for script frames. These are
  the only elements carrying `r-…/step-<k>` ids today.
- Deep links resolve the deepest existing `r-<ref>` element: `packages/mockup-loop/site/Site.tsx:536`.
- `steps` players autoplay on a 2.5 s interval: `Player` `packages/mockup-loop/site/Site.tsx:76`, `:80`, `:83`.
- Mock-only aliases come only from the options file, returned by the plugin's
  `config()` (`packages/mockup-loop/src/mock-site/plugin.mjs:92`, `:103`); Vite merges a
  plugin's `config()` aliases IN FRONT of the existing ones (`mergeAlias(a, b)` →
  `[...b, ...a]`, `node_modules/vite/dist/node/chunks/dep-Dm0c1Wj2.js:7302-7308`), so
  options aliases already win over the app's today (`env.mjs:225-226` merges only plugins).

### B1 — Gate = do not mount

A scripted `PaneFrame` keeps `on=false` until Play / a segment is clicked; no iframe
exists before (spike: `live = !isScripted || on`). Unmounting is the stop: no pause
state to leak, zero CPU and zero requests for unplayed panes. Iframe `src` adds
`&mkOnce=1`. Switching the Locate Desktop/Phone view re-keys the pane (unmount → overlay).

### B2 — Play once via the runtime, not the shell

`mkOnce=1` (or `loop:false`) → one loop, gate `loop:false`, `hold` at N
(`pane-runtime.ts`). Headless `mkLoops=N` keeps looping, so `mock-check` / `mock-video`
are unchanged. Without a thumbnail the runtime measures first, then `reset()` remounts
and plays visibly from step 1 (spike: `if (i > 0 || measure) await reset()`): the
measuring run never consumes the play. With a thumbnail the shell passes
`&mkStageH=<h>`: the runtime skips `measureStage` and posts `mkStage` = h at once.

### B3 — Seek = rewind + one released step

`StepGate.seek(j, play?)`: held → reject `Rewind(j-1)` now; otherwise the next `wait`
rejects it (a segment clicked mid-step acts after that step). After `playLoop`'s silent
replay to `j-1`, the landing `wait` releases step j once; paused → holds after it,
`play` → runs on. Replay = `seek(1, true)`. The runtime posts `mkAt {k}` before each step
and at the end; the bar renders from it. A segment clicked before mount is queued and
sent on `mkReady`. After a failed run the gate is stopped: Replay / a segment re-keys
the iframe (fresh document) with the seek queued. Extract the seek branch of `wait`
into a helper (Biome complexity limit 15). Bar: fixed one-line height, label ellipsized.

### B4 — Stop on leave, never on layout shift

`useStopOnLeave(ref, active, stop)`: IntersectionObserver; off screen AND reviewer
input since activation → stop; off screen without input → `scrollIntoView({block:"nearest"})`
(panes above finished loading and grew; spike finding: without this a pane was pushed
away and stopped within 2 s). Input = trusted `wheel`, `touchmove`, `keydown`,
`pointerdown` (covers scrollbar drag: the event targets the root element), and
`hashchange` (reference links). Panes forward trusted input to the shell as `mkInput`
(an event over an iframe never reaches the parent window). `visibilitychange` hidden →
stop. Shared by `PaneFrame` and `Player`. The shell's `scrollIntoView` is a top-page
action, outside "A pane never scrolls the reviewer's page" (pane-internal calls).

### B5 — One Locate frame, ids where links land

One `LocateView` per mock, Desktop / Phone switch (`aria-pressed` buttons), one
`PaneFrame` keyed by kind; the active pane carries `r-<id>/<kind>/proposed`. The hash
parser (`parseRef`, not a substring test) selects Phone for any `locate-phone` reference,
on load and on every `hashchange`. Each step-bar segment carries
`r-<id>/<frame|kind>/<side>/step-<k>`; deep links scroll to and flash it without
starting the pane. Overview: one `L` card with a `+ phone` chip. `steps` players with
phone steps load only the shown step's static pane (static content, not an animation).

### B6 — Thumbnails

- **Thumbnail = stage.** When a current thumbnail exists the pane's stage is its
  height (B2 `mkStageH`); no live pre-measure, so no 938 vs 970 px mismatch (spike
  finding: top-level vs embedded `stageHeight` differ by 32 px). Growth stays only for
  live content taller than the stage.
- Runtime `mkThumb=1`: `measureStage`, remount at step 0, publish `window.__mkThumb={h}`.
- **Same harness as live**: the generator opens the shell, inserts an iframe of width W
  and height h (start 240) with `?pane=<spec>&mkThumb=1`, reads `__mkThumb` from the frame,
  sets the iframe height to it and reloads, until two runs agree (max 4, the spike's
  convergence loop), then screenshots the iframe element. Test: thumbnail h equals the
  embedded stage after step 0 and after the tallest step. Rendered with Highlights off.
- Generator (`thumbs.mjs` `makeThumbs`, needs a running site, `--url` default 5299,
  exits non-zero naming the URL when none answers): specs + widths from the section's
  `data-mk-thumbs` (`[[spec, width]]`), concrete themes from the site config
  (`system` resolves to its dark/light ids); for each pane × theme one page at that
  width with the theme stored first; it records every project file the page loaded
  (Playwright `request` URLs under `/@fs/` or the root, mapped to paths) as `deps`.
  Writes `<file>.png` + `<file>.json {spec, theme, w, h, deps:[{path, mtimeMs}]}`.
  Dependency URLs: strip the site base and the query string, map `/@fs/<abs>` and
  `/<root-relative>` to files, drop `node_modules` and the Vite deps cache.
- File name = base64url(`spec|theme`) + `.png` (unique, pattern `^[A-Za-z0-9_-]+\.png$`).
- Current = every `deps` file exists with the recorded mtime (plugin checks on index
  requests), and width + theme match. Not current → no image, page problem `NO THUMBNAIL <spec>`.
- Shell fetches `GET __mock/thumbs?mock=<id>` (index `{spec:{theme:{w,h,url}}}`, current
  only) BEFORE it first renders that mock's section, so first paint has final heights.
  The plugin caches each mock's index and drops it on any Vite watcher change, so a page
  open costs no `stat` storm. The `system` theme resolves through `prefers-color-scheme`
  to its dark / light thumbnail.
- `GET __mock/thumb/<name>`: query stripped, one decoded segment (a malformed `%`
  sequence → 404, never 500), matches the pattern, no `..`,
  `path.resolve` stays inside the thumbs dir, `lstat().isFile()` (no symlinks), else
  404 without reading. `cache-control: public, max-age=31536000, immutable` (URL carries
  `?v=<max mtime>`). Images load only for panes near the viewport (same lazy observer).
- `mock-check <mock-id>` renders thumbnails after passing loops unless `--no-thumbs`;
  a thumbnail failure is printed as a warning naming the pane (exit code unchanged) and
  is fatal only with `--strict-thumbs`; total thumbnail budget 180 s.
- Budget: opening a mock page loads 0 pane documents for scripted panes; requests on
  open for the 27 settings mocks (task) are measured before/after and must drop.

### B7 — Fullscreen

`useFullscreen(wrap)`: control shown only when `document.fullscreenEnabled`; ⛶ toggles
`requestFullscreen` on the pane wrapper. In fullscreen the pane drops the column scale
(`useFit`) and gets CSS `zoom = min(0.96·innerW/(W+2), (innerH−72)/(h+2))` from its own
layout size W×h. Styles for `.mk-fs`, `.mk-fs-box`, `.mk-thumb-cover`, `.mk-play-thumb`
(overlay translucent over the image; `background-size: 100% 100%` so a scaled Locate
placeholder fits).

### B8 — Derived aliases (generic imports; not in the spike)

Never drop entries other plugins add (object-form entries with `customResolver`
survive). Final first-match order: options aliases, the app build config's aliases,
other plugins' entries, TypeScript paths. Implement it with a `config(cfg)` hook with `enforce: "post"` that MUTATES `cfg.resolve.alias`
(normalized to array form) to `[options, ...existing-without-options, tsPaths]` instead
of returning aliases (a returned list would be merged in front, putting TS paths before
the app's). Test: one key defined as options alias, app alias and TS path → options
target; app vs TS path → app target.
- TypeScript `paths` come from the app config's nearest `tsconfig.json`, following
  `extends` (relative or package) and `references` (e.g. `tsconfig.app.json`), JSONC
  tolerated; targets relative to `baseUrl`, else to the config that declares `paths`;
  `"x/*"` → prefix alias, exact keys → exact alias, catch-all `"*"` skipped, first
   target that exists.
Workspace packages are NOT aliases: a `resolveId` fallback in the mock-site plugin runs
after normal resolution (`this.resolve(id, importer, {skipSelf:true})` returned null)
and maps `<name>/<sub>` into the package directory only when that file exists (with the
build's extension probe). Packages come from `pnpm-workspace.yaml` `packages:` and/or
`package.json` `workspaces`, patterns `dir/*` / `dir/**` expanded with `readdirSync`, `!`
negations honoured. A subpath the package's `exports` resolve keeps resolving through
`exports`; the bare name and `<name>-x` are untouched.
Log the derived entries once on start. No project-specific names in the package.
The dashboard's own `mockups/mock-site.config.ts` aliases stay.

### B9 — Unchanged on purpose

- `loop: false` stays accepted; in the site it equals the default play-once, and headless
  `mkLoops=N` ignores it as before (loops N times).
- `?pane=<spec>/step-<k>` documents (run silently to k and stop) stay for headless use.
- `NO PHONE LOCATE` keeps its token; specs elsewhere saying "phone Locate frame" now mean
  the Locate frame's phone walk.

### B-Risks

- Reviewers who relied on autoplay or reduced-motion strips lose them; Play is one
  click and user-initiated motion meets WCAG 2.3.3.
- E2E specs encode the old behaviour and move with this change
  (`tests/e2e/mock-site/mock-player.spec.ts`, `mock-locate.spec.ts`, `mock-site.spec.ts`).
- A fresh clone has no thumbnails until `mock-check` / `mock-thumbs` runs; the page says
  so with `NO THUMBNAIL`, and panes fall back to measuring (one resize on Play).

# Appendix — Decisions log (2026-12-03)

Binding for the build; recorded from the planning session. Mocks remain the source of truth.

## User decisions

1. Settings is GLOBAL ONLY: no scope switch, no "Applies to" picker, no folder banner, no Inherited / Set in this folder chips inside Settings (the folder-scope mock's A and C are rejected). A global row that some folder overrides may say so ("Differs in N folder(s)"): B, frame 3 of mockups/2026-12-03-folder-scope-question.
2. Folder settings = a separate surface, titled with the folder's full name ("in <parent path>"), showing only the folder pages: Add-ons, Library, Session cards, Agent instructions, Folder access. Mocks: mockups/2026-12-03-folder-scope-question frame 4, and the B frames of mockups/2026-12-01-settings-folder-scope.
3. The way in: the folder header's existing folder-cog menu (FolderActionsMenu). "Folder settings" (renamed from "Directory Settings"; the old name and routes keep redirecting) is the FIRST item, "Remove from sidebar" the LAST. These move out of the menu into Folder settings: Group sessions by, Pin, Project setup, Refresh folder, Index now. Folder settings also shows "Remove from sidebar" (never "Unpin"), with the menu item's confirm when sessions are running (W3). Skill Atlas moves to Library. Mock: mockups/2026-12-03-card-menus.
4. Session card ⋮ menu: NO change (deferred to a later change).
5. First run: the start page (Landing, inside the full dashboard, sidebar visible) shows today's greeting (π, "Welcome to pi-dashboard", "A few quick steps to get your first session running.") and then the setup steps themselves, plus an always-visible "Skip setup". After Skip or leaving, the same start page opens at the next step. No separate Continue card, no full-screen setup. Settings "Get started k/5 (superseded by V1: k of 3)" opens the start page at the next step. Mock: mockups/2026-12-03-landing-while-setup.
6. Confirmed: /settings/general → appearance; first open with no remembered page → Providers; unknown page ids → last page used; other old-id redirects as written; auth-key two-segment dirty attribution; session-cards edits apply at once (no Save bar there); pi page: one Save applies Form+JSON, the JSON tab shows Form edits, last-edited tab wins on conflict with a notice; `?file=` names a Global file with a `global:` prefix; instruction files = AGENTS.md / CLAUDE.md at the folder root plus nested AGENTS.md (no skill or agent markdown); a literal `~/` is saved unchanged (rewritten for display only).
7. Always: use real config keys and keep every protection.

## Security decisions

Conflicts: keep the writer's resolutions 1-9 (12-hour expiry; mock preset names; "Why?" labels as in the mocks; setup-script dialog keeps a "Trust this folder" switch, off on open; trusted-networks list in both modes; tunnel offline until sign-in or a paired device guards it (superseded by V3: no new tunnel rule); real config keys; sudo cache capped at 60 min, so Secrets offers at most 1 hour; "Dismiss all pending" semantics kept, label may read "Deny all").
Open points:
1. Folder access "Add folder" / "Change to read & edit": the existing rule (the Access page reviews and revokes, never creates grants) STAYS. Do not specify these controls. Note them as a mock deviation awaiting user approval.
2. "Trust folders added without a dialog" (was "Trust folders in pi when I add them") maps to the existing `sources.pinned` default of the pi trust mirror (no new key) and shows its real value, on by default (U2).
3. CORS origins, KB source trust and preview-egress grants: listed on Folder access under an "Other grants" section.
4. The Trusted in pi section keeps the piTrustMirror switches, reason codes and live-trust settings.
5. "Run once" in the setup-script dialog = no stored trust.
6. The migration banner lives on Devices.
7. "Remember a 'no' for": do not specify (no confirmed key).
8. Add deltas for the overlapping capabilities (read each openspec/specs/<cap>/spec.md; MODIFY only what the mocks change and keep every scenario name):
   - access-grant-dialog: default choice is the project root; with no project root, the narrowest folder, as today.
   - access-grant-yolo: "Stop asking" offered in the prompt counts as a fresh activation with an explicit scope and length; NO "Add 15 minutes" (a longer window needs a new activation).
   - sudo-credential-prompt: a bounded "Remember for" ≤ 60 min with end time.
   - worktree-init-hook: prompt only when a hook exists, with script path, Show script and durations in words.
   - credential-vault, host-admission, lan-knock-pairing, qr-device-pairing, remote-access-wizard: only where a mock moves or renames their UI.
9. No project root → narrowest folder (as today).
10. /settings/security → security-overview.
11. Settings is GLOBAL ONLY (see User decisions above): remove any folder-scope wording from your files.

## Test-plan clarifications (C1–C25)

C1 Expiry: 12 hours idle (real LOCAL_PROOF_IDLE_MS) is behaviour only; the copy names no hours: "Your access expired. Run the command again." (trust-and-credential-boundaries), and Ready shows no "Stays unlocked until …" line.
C2 One lockout screen; use the trust-and-credential-boundaries wording in both specs.
C3 (superseded by V1) Get started total = 3: Connect a model, Default model, Project folder. Pair your phone is optional and never counted.
C4 Welcome = the trust preset. Picking it writes the preset's existing keys on Continue (same write path as Overview presets); done = preset saved.
C5 `/setup` renders the start page (inside the dashboard, sidebar visible), same as decision 5. No standalone page.
C6 Built-in drafts never block page switches, so search shows no unsaved-changes dialog either.
C7 `auth.bypassHosts` ("Hosts that skip sign-in") lives on Security & access › Devices › Advanced; search points there. Security & access › Overview › Advanced keeps "Paths that skip sign-in" (`auth.bypassUrls`).
C8 "Add 15 minutes" is removed everywhere (incl. directory-settings-page).
C9 A new Stop asking while one runs = a fresh activation: the end time becomes now + the new length.
C10 Add a requirement (trust-and-credential-boundaries or access-grant-dialog): access denials for paths under the same project root that arrive while a prompt for that root is open join that ONE dialog (one prompt per project root); different roots get separate prompts.
C11 Other dashboards lives under System.
C12 Yes: a preset that changes `bindHost` puts the Save bar into its needs-restart state.
C13 An expired pairing code shows "Code expired" + "New code".
C14 (label per U2: "Trust folders added without a dialog") The switch shows the EFFECTIVE value of `sources.pinned` (stored, else its current default `true`) and writes `sources.pinned` on Save. No default changes.
C15 Library tabs are encoded as `/settings/library/<tab>`; old ids redirect to their tab.
C16 Folder Session cards and Group sessions by apply at once.
C17 (revised) `cacheMinutes` is clamped 0-60 on parse, so there is no stored-above-60 case and no notice. The per-answer window never exceeds `cacheMinutes` (V2).
C18 While the JSON tab holds invalid JSON, the Form tab is read-only with a notice "Fix the JSON first".
C19 Proposal and design get corrected by the parent (not you).
C20 Budgets: settings shell first paint <= 200 ms after navigation (data may still load); open-to-interactive p95 <= 500 ms on the seeded harness; search results update <= 50 ms per keystroke; lockout poll every 2 s.
C21 Yes: 0 serious or critical axe violations is the gate.
C22 "Show all N" only when there are more than 5 add-on pages.
C23 (superseded) Esc in an empty search box closes Settings, as today.
C24 Test & save times out after 15 s: "Couldn't reach <provider>." + Retry; network failure shows the same message.
C25 Malformed or unknown `:encodedCwd`: Folder settings shows "This folder isn't in your sidebar" with a link back to the dashboard.

## Doubt review cycle 1 (2026-12-03) — user decisions

- U1 Setup "Project folder" = choose a folder and add it as a working folder (pin); no access grant; pi asks through the normal prompt later.
- U2 The `sources.pinned` switch shows its real value (on by default), labelled "Trust folders added without a dialog".
- Esc keeps the existing shortcut (empty search box → closes Settings); replaces C23.

## Doubt review cycle 2 (2026-12-04) — user decisions

- V1 Setup finished = Connect a model + Default model + Project folder (pinned or workspace folder); derived, nothing stored; "Get started k of 3"; phone pairing never counted.
- V2 Sudo "Remember for" choices never exceed the operator's `cacheMinutes`.
- V3 No new tunnel server rule; only the "Anywhere" preset requires sign-in before its Save.
- V4 The setup step's "Trust this folder" switch is the Add folder dialog's switch (same write, off on open).
- Retired test ids (approved): `tree-gutter`, `instructions-back-confirm` (removed instructions tree / phone master-detail).

## Doubt review cycle 3 (2026-12-04) — agent calls (overridable)

- H1 Setup opens at Welcome when no counted step is done, else at the first counted step not done; Welcome is never "done".
- H2 "From anywhere" chosen in setup without sign-in: saves the other keys, tunnel stays off with a notice pointing to Security & access › Remote access.
- H3 A setup preset that changes `bindHost` offers "Restart now" before Pair your phone; pairing waits until the LAN address answers.
- H4 Ready ticks Project folder for a pinned or workspace folder.

## UI-consistency cycle 2 (2026-12-04) — user decisions

- W1 Setup "Pair your phone" renders the same pairing view as Security & access › Devices › Pair a device (QR, link/copy string, fingerprint, URLs, the device's 8-digit code typed on the dashboard, approval); no setup-only pairing code card.
- W2 "From anywhere" in setup: the phone step pairs through the tunnel link and shows the pairing view only once the tunnel is on, else "Pair later"; no Wi-Fi address; no restart (`bindHost` stays `127.0.0.1`).
- W3 "Remove from sidebar" everywhere, Folder settings too (never "Unpin"), with the same confirm when sessions are running.

