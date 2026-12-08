# Design

## Context

See proposal.md for the motivation. Current state on branch `os/redesign-settings-ux-and-onboarding`:

- **Frame.** `RouteBackedOverlay` renders Settings as `Dialog size="full" flush` with `opaqueBackdrop`. The panel is `max-w-[95vw] max-h-[92vh]`, and the underlay is hidden behind an opaque backdrop.
- **Placement.**
  - `lib/settings-promotions.ts` resolves `nav` hints, limited to first-party plugins and the `models` and `resources` groups.
  - `pages/addon-pages.ts` drops `roles` and `skill-atlas` by name (`BUILT_IN_HOME_PLUGINS`).
  - `DefaultModelPage` looks up `pluginRows.find(r => r.id === "roles")`.
  - `LibraryPage` checks `"skill-atlas"`.
  - `search/settings-index-data.ts` holds a hand-written `roles` entry.
  - All of these are rows in `scripts/plugin-boundary-allowlist.json`.
- **Already done on this branch, uncommitted, approved in review:**
  - rail warnings in words, with the `RailBadgePill` second line;
  - the Add-ons tab "Needs attention N" with no banner;
  - no recommended model (`DefaultModelPage`, `ModelStep`, `setup-providers`);
  - the Advanced header radius;
  - the Roles `Section` without `flush`.

## Goals / Non-Goals

**Goals:**
- One resolver decides each plugin's placement.
- Core files name no plugin.
- The Settings frame matches the approved mocks.

**Non-Goals:**
- Changing plugin page chrome.
- Phone layout changes. The phone keeps its grouped list, and only membership comes from placement.

## Decisions

### D1 (durable): `placement` is a sibling of `nav` on the claim, and `nav` maps to `rail`

The manifest gains `placement?: { kind: "addons" } | { kind: "rail"; group; label; description?; order? } | { kind: "embed"; page; title; order? }`.
- The validator normalises: if there is no `placement` but there is a valid `nav`, it sets `placement = { kind: "rail", ...nav }`. It keeps `nav` on the projected claim for older clients.
- An invalid `placement` is dropped with a warning, the same rules as `nav` (D-drop, never unload a plugin).
- Text rules (NFKC, trim, label at most 40 characters, no control or format characters) reuse the `nav` helpers.

Rejected alternatives:
- Widening `nav` with `kind`. `nav` has a fixed meaning in four specs, and overloading it would hide the "embed" semantics.
- A new slot `settings-embed`. A plugin would need two claims for one UI, and `SettingsSectionByPluginSlot` already renders a plugin's section anywhere.

Embed `page` values are host page ids from the page registry. The allowlist is `default-model` and `library`.

### D2 (durable): one client resolver, `resolveSettingsPlacements(rows)`, replaces `resolveSettingsPromotions` plus `BUILT_IN_HOME_PLUGINS`

It returns:
- `rail: Map<group, SettingsPromotion[]>`, with the same collision, reserved-label and order rules as today;
- `embed: Map<pageId, EmbeddedSection[]>`, each entry `{ pluginId, title, order }` sorted by `order`, then id;
- `addons: Set<pluginId>`, everything else.

The first eligible claim per plugin wins, as today. `promotions` remains as a view over `rail` so `PluginSettingsPage`'s compact chrome and the dirty-dot code keep their inputs.

Rejected alternative: a separate embed resolver. Two resolvers could disagree about a plugin and list it twice.

### D3: host-owned `<EmbeddedPluginSections page>`

- **Sections:** for each embedded plugin it renders a kit `Section` titled `title`, with `PluginSettingsPageProvider` and `SettingsSectionByPluginSlot`. Disabled plugins are hidden.
- **Advanced switches:** `<EmbeddedPluginSwitches page>` adds one "<displayName> add-on" `RowSwitch` per embedded plugin, using `pluginToggle`, inside the host page's `Advanced`.
- **Pages:** `DefaultModelPage` and `LibraryPage` call these components with their own page id. `LibraryPage` renders the sections inside the Skills tab, so Skill Atlas's own section supplies its "Skill Atlas" button.
- **Redirect:** `/settings/plugins/<id>` for an embedded plugin uses the existing promoted `replace`-navigation, extended from `roles` to any embedded plugin.

### D4: search entries for embeds are derived at runtime from the resolver

There is one hit per embedded section: label = `title`, crumb = host page, page = host page id. This replaces the static `roles` row. The static `demo` row moves behind the generic test-fixture rule and names no plugin.

### D5: the frame is a `RouteBackedOverlay` prop

`RouteBackedOverlay` gets `frame="window"`, and the Settings call site in `App.tsx` uses it in place of `opaqueBackdrop`. Window mode:
- the panel is `max-w-[1040px] h-[88vh] max-h-[760px]`, with rounded corners, border and shadow;
- the backdrop is the normal scrim, and the underlay is visible.

The header gets "Esc to close". The rail and the content scrollers get the bottom fade mask from the approved mock. Folder settings keep their current frame.

### D6: the boundary allowlist shrinks

Rows for `roles`, `roles-card`, `roles-addon`, `skill-atlas` and `demo` in `addon-pages.ts`, `DefaultModelPage.tsx`, `LibraryPage.tsx` and `settings-index-data.ts` are removed. The gate's STALE rule proves they are gone.

## Risks / Trade-offs

- **Old cached `GET /api/plugins` payloads** carry `nav` but no `placement`, and Roles would show as a rail entry → the client also reads a claim's `nav` as `rail`, but the roles and skill-atlas manifests now declare `embed`, so a fresh server gives the approved screen.
- **A 760 px cap is short for the pi JSON editor** → the content area scrolls. The fit check covers width only, which is what the user asked for.
- **An embedded section must join the Save Bar** → it renders under the same `PluginSettingsPageProvider` as the plugin page, so its draft source registers the same way. `SettingsPromotedDirty` covers this.

## Seams under test

- `validateManifest` (runtime): catches malformed placements and the `nav`→`rail` mapping. It misses host-side honouring.
- `resolveSettingsPlacements` (client, pure) (new; replaces `resolveSettingsPromotions`): catches trust, allowlist, collisions and ordering. It misses rendering.
- `SettingsPanel` rendered at `/settings/default-model` and `/settings/library` with a mocked `GET /api/plugins`: catches embed rendering, the Advanced switch, the redirect, search hits and Save Bar membership. It misses the real plugin bundles.
- `RouteBackedOverlay` with `frame="window"`: catches panel size classes and the visible underlay. It misses pixel layout, which the mock site and e2e cover.
- `scripts/check-plugin-boundary.mjs` default mode: catches any plugin literal left in core settings files.
