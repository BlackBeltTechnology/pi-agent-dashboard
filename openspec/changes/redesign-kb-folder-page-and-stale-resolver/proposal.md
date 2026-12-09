# Proposal: KB page in Folder settings, and resolving stale rows from the KB slot

## Why

The per-folder Knowledge base page (`/folder/:cwd/kb`, `KbSettingsPanel`) does not follow the redesigned Settings design (`redesign-settings-ux-and-onboarding`):
- it has its own back-arrow header;
- it has its own Save / Save and reindex buttons instead of the Save bar;
- it uses Tailwind palette colours instead of severity tokens;
- every row carries reorder and remove buttons instead of a ⋮ menu;
- it has no page sentence, and raw config keys sit in the rows.

The KB slot shows a `⚠ N` stale count: AGENTS.md rows whose file changed after the row was last checked. Nothing on screen acts on it. `kb dox triage` already recovers each row's diff. Judging rows, applying the result safely and re-acknowledging them still means manual CLI work, and nothing runs it in parallel on a cheap model.

## What Changes

- **ALWAYS follow the mocks**: the mocks in `mockups/` are the source of truth for every screen, label, order and state. When code, spec text and a mock disagree, the mock wins, and any deviation needs the user's approval first.
  - Mockup: `mockups/2026-12-08-kb-folder-page` (in this change)
  - Mockup: `mockups/2026-12-08-kb-stale-resolve` (in this change)
- **KB page becomes a Folder settings page**: Folder settings › Add-on settings › Knowledge base, at `/folder/:cwd/settings/addon/kb`.
  - The host renders the page frame (PageHeader, column, Save bar). The plugin renders the body from the runtime settings kit, which gains a help tip, group actions and help, an item icon, and an overflow menu.
  - Groups:
    - Settings file (only without a project file: Create settings / Copy from parent);
    - Index (one state-varying KB action, plus the Stale rows item with Resolve…);
    - Sources (item rows; Set priority, move and remove in ⋮; Add source in a dialog);
    - Files and storage (globs one per line, index file);
    - Try a search.
  - Edits go through the Save bar; a change to sources or globs reads "Save and reindex".
  - No KB client component uses a palette class.
  - `/folder/:cwd/kb` redirects to the new page.
- **Folder settings amendment** (user decision 2026-12-08): the folder rail gains an "Add-on settings" group for plugin folder pages, through a new host slot `folder-settings-page`.
  - A folder-menu item can name its plugin's page (`homePage`), so the KB maintenance action appears once.
- **Stale count becomes a button on worktree session cards** (`kb-stale-resolve`, beside the pill). The sidebar pill is unchanged: its stale marker stays inside it, and the pill opens the KB page, which offers Resolve…
- **Resolve stale rows**:
  - **Confirm.** Clicking the button asks first. The confirm shows the rows to check, the rows left stale, the `fast` role, `min(8, subagent limit)` agents in parallel, and that nothing is committed.
  - **Start session.** A visible session starts in the folder ("KB: resolve N stale rows"). You stay where you are, and a toast with Open appears once the session is known.
  - **The session runs the bundled `dox-resolve-stale` skill:**
    1. `kb dox triage --json`.
    2. `Explore` subagents on `@fast` judge batches in parallel. They are read-only by prompt and answer with JSON.
    3. A new `kb dox resolve` command validates, applies, lint-checks and restores, then acks only fully resolved targets, under a file lock.
    4. A summary in the chat. The AGENTS.md diff stays uncommitted.
  - **One resolver per folder.** While it runs, the button spins and opens the session.
- **Server**:
  - Triage runs in a worker thread with a 10 s deadline and an in-memory summary cache. Nothing is written under the folder.
  - `GET /api/kb/stale-summary` (observe tier).
  - `POST /api/kb/resolve-stale` (operate tier, origin gate, cwd hold `kb:resolve`, synchronous reservation, spawn tracked through `pluginRef`).
  - `/api/kb/stats` gains an optional `resolver` field, and its stale count converges to the triage count.

## Capabilities

### New Capabilities
- `kb-dox-stale-resolver`: covers
  - the stale summary and the worker-thread triage;
  - the single-flight resolver spawn and its running state;
  - the confirm and its disabled states;
  - the toast and Open;
  - the stale-count controls;
  - the bundled skill.

### Modified Capabilities
- `kb-plugin-settings`: the Folder settings page built from the runtime kit; globs one per line; item rows with ⋮; the Stale rows item; bootstrap in the Save bar; no palette classes.
- `kb-plugin-folder-section`: the card stale button (sidebar unchanged); the redirect route; the menu item's `homePage`; token rules for both forms.
- `kb-plugin-stats`: the `resolver` field, polling while a resolver runs, and the converging stale count.
- `kb-dox-tree`: the transactional `kb dox resolve`; locked staleness writes.
- `directory-card-layout`: the card placement may add the KB stale-resolve sibling.
- `directory-settings-page`: the "Add-on settings" group in Folder settings (amends the redesign); no duplicate maintenance items.
- `dashboard-shell-slots`: the `folder-settings-page` slot; `useShellToast()` with a tray in both layouts.
- `folder-actions-menu`: `homePage` on menu items.
- `plugin-host-api`: the runtime additions (`folderSettingsHref`, `useShellToast`, kit parts, `saveLabel`, dialog `autoFocus`, `homePage`) and a minor version bump.

## Impact

- **Code**:
  - `packages/kb-plugin`: client components, `useKbAction`, the stats store, server routes, `triage-worker.mjs`, the resolver registry, `skills/dox-resolve-stale/`, and claims.
  - `packages/kb`: `kb dox resolve` and the staleness lock.
  - `packages/kb-extension`: the lock in `saveStaleness`.
  - `packages/shared`: slot types and props, route tiers.
  - `packages/dashboard-plugin-runtime`: the kit additions, `useShellToast`, `./sdk` `folderSettingsHref`, the manifest validator, the `kb:resolve` hold origin, and the host API surface.
  - `packages/client`: the Folder settings route, rail group and page frame, `PluginToastHost` in both layouts, and the maintenance `homePage` filter.
- **Depends on** `redesign-settings-ux-and-onboarding`, and amends its Folder settings rail rule. After that change is archived, the directory-settings-page delta becomes a MODIFIED (task 0.1).
- **Needs** the optional `pi-dashboard-subagents` extension for the resolver. Start is disabled without it.
- **APIs**: two additive kb routes and an optional `resolver` field on `/api/kb/stats`. Old KB URLs redirect.
- **Cost**: each resolve spends fast-model tokens, about one diff read of ≤ 6000 characters per row. The confirm states the count first.
- **Rollback**: revert the plugin and runtime additions. Every addition is optional or additive, and an unclaimed slot renders nothing.

## Discipline Skills

- `security-hardening`: a browser POST spawns an agent session. It goes through the origin gate, cwd admission, a constant prompt and single-flight; LLM decisions are path-contained by `kb dox resolve`.
- `performance-optimization`: triage moves off the event loop into a worker thread with a deadline; summaries are cached in memory.
- `observability-instrumentation`: logs for spawns, refusals, releases and worker timeouts.
- `doubt-driven-review`: the new public slot and runtime API surface before they stand.
- `review-code`: before commit.
