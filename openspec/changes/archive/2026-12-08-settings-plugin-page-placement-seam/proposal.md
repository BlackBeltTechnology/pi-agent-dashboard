# Proposal

## Why

Review of the shipped Settings redesign (`redesign-settings-ux-and-onboarding`, PR #1279) found the full-window Settings overlay pins the rail to the left edge and leaves the right side empty on wide screens. It also found warnings repeated on one screen and shown as a bare ⚠ icon, and a hard-coded, outdated "recommended" model offered when no Default model is set. The redesign also embeds some plugins' settings inside core pages by naming the plugins in core (`roles`, `skill-atlas`, `demo`). Those names sit as exceptions in the plugin-boundary allowlist, and core overrides the plugins' own `nav` hints, so no plugin can choose where its settings appear. This change is the rework of that ship, decided in review on 2026-12-08 against the approved mocks.

## What Changes

- Settings opens as a smaller window over the dimmed dashboard (1040 px wide, at most 760 px tall; about 88% of the window on smaller screens) instead of a full-window opaque overlay. The rail and the page fade out at the bottom when they scroll. Long names and paths wrap instead of widening a row.
- Every Settings page fits that window: nothing overflows sideways (all 21 pages checked).
- A problem is flagged once per screen, in words, never as an icon alone:
  - the rail item shows a second line such as "6 need attention" or "Not set";
  - the Add-ons page has no warning banner, and its third tab reads "Needs attention 6" instead of "⚠ 6";
  - Services shows "1 need attention" instead of a red icon;
  - the Default model page shows no warning notice and no "Not set" pill on its row; only the rail says "Not set".
- **BREAKING (UI)**: no recommended model anywhere. The "Use claude-sonnet-5-5" action on Default model & roles and the "Use <recommended>" button in Setup are removed, and so is the per-provider recommended model id. The user picks from the models of their connected providers.
- A plugin declares where its settings appear with one optional `placement` on its `settings-section` claim:
  - `addons` is the default, and is what happens when nothing is declared: the plugin's own page in the Add-on settings group;
  - `rail` gives it its own entry in an allowlisted rail group;
  - `embed` puts a section inside an allowlisted core page. For `embed`, the host adds the "<Plugin> add-on" switch under the page's Advanced section and indexes the section for search.
  - The existing `nav` hint keeps working and is read as `rail`.
  - An invalid placement falls back to `addons` with a warning.
  - Only first-party plugins may use `rail` or `embed`.
- Roles (`embed` on Default model & roles) and Skill Atlas (`embed` on Library) register like any other plugin. Core no longer names them, and the plugin-literal rows this redesign added to `scripts/plugin-boundary-allowlist.json` are removed.
- Polish:
  - the Roles section gets the same inner padding as the other sections;
  - the open Advanced header's hover fill is square at the bottom;
  - Roles rows use the main session's model chip, right-aligned.
- Mockups, already approved (moved into the archived redesign change):
  - `2026-12-08-settings-shell-v2`
  - `2026-12-08-settings-frame-in-context`
  - `2026-12-08-settings-dialog-fit`
  - `2026-12-08-settings-add-ons-v2`
  - `2026-12-08-settings-library-v2`
  - `2026-12-08-settings-openspec-v2`
  - `2026-12-08-settings-plugin-placement`

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `settings-panel`: the Settings frame is a smaller window over the dimmed dashboard. Rail warnings are in words. A missing Default model is flagged once, with no recommendation. The Models group and the Add-on settings membership come from plugin placement instead of named plugins.
- `dashboard-plugin-loader`: the `settings-section` claim gains `placement` (`addons` | `rail` | `embed`). `nav` is read as `rail`. Embedded sections are the only exception to own-page-only rendering, and no plugin is named.
- `roles-settings-ui`: Roles declares `embed` on Default model & roles.
- `skill-atlas`: Skill Atlas declares `embed` on Library and is shown on the Skills tab through that placement.
- `settings-setup-flow`: the Default model step offers no recommended model.
- `plugin-settings-consistency`: the Add-on settings group lists the plugins whose placement is `addons`.
- `plugin-core-boundary`: the settings plugin-literal allowlist rows are removed.

## Impact

- Client:
  - `components/settings/**`: shell, rail model, placement resolver, DefaultModelPage, LibraryPage, search index, kit Advanced and Section;
  - `components/packages/UnifiedPackagesSection.tsx`;
  - `components/setup/{ModelStep,setup-providers}.tsx`;
  - `components/overlay/RouteBackedOverlay.tsx`;
  - `App.tsx` (Settings overlay call site).
- Runtime and shared types: `dashboard-plugin-runtime` manifest validator and README; `shared/dashboard-plugin/manifest-types.ts`.
- Plugins: the `roles-plugin` and `skill-atlas-plugin` `package.json` claims.
- `scripts/plugin-boundary-allowlist.json`.
- Tests: unit and component tests under the files above; e2e specs that open Settings.
- Ships in PR #1279. Plan PR #1283 is superseded.

## Discipline Skills

- **`deepen-modules`** — the `placement` claim field replaces core's per-plugin
  literals with one plugin-declared seam; the host keeps only the shape check.
- **`scenario-design`** — the Settings window frame, the needs-attention text
  and the placement rules are pinned by unit tests plus the ported Settings
  e2e specs.
- **`review-code`** — the step-4.5 local review applies its rubric.

`security-hardening`, `performance-optimization` and
`observability-instrumentation` do not apply: no new input boundary, no hot
path (the search p95 bound moved to the budget lane unchanged), no new
telemetry.

## Non-goals

- A user-facing "pin to rail" control (the user may want it later, but it is not decided).
- Third-party plugins using `rail` or `embed`.
- New server routes or protocol changes.
