## ADDED Requirements

### Requirement: Retired settings page ids redirect to their new pages

A Settings or Folder settings URL that names a retired page id SHALL `replace`-navigate (no extra history entry) to the new page that took its place, before the surface renders. The full Settings table is owned by `settings-panel` ("Retired settings page ids redirect"); the Folder settings table by `directory-settings-page` ("Legacy folder page ids SHALL redirect"). An unknown Settings page id SHALL open the last page used and replace the URL with it.

#### Scenario: Old Security URL redirects
- **WHEN** a client navigates directly to `/settings/security`
- **THEN** the URL SHALL be replaced with `/settings/security-overview` and the Overview page SHALL render
- **AND** browser Back SHALL NOT return to `/settings/security`

#### Scenario: Old Gateway URL redirects
- **WHEN** a client navigates directly to `/settings/gateway`
- **THEN** the URL SHALL be replaced with `/settings/remote-access`

#### Scenario: Old folder instructions URL redirects
- **WHEN** a client navigates directly to `/folder/<encodedCwd>/settings/instructions`
- **THEN** the URL SHALL be replaced with `/folder/<encodedCwd>/settings/agent-instructions`

#### Scenario: Unknown page id replaces the URL
- **GIVEN** the last Settings page used on this browser is Devices
- **WHEN** a client navigates directly to `/settings/bogus`
- **THEN** the URL SHALL be replaced with `/settings/devices`

### Requirement: Library tabs are addressed by URL

Settings › Extend › Library SHALL be addressed as `/settings/library/<tab>` and Folder settings › Library as `/folder/:cwd/settings/library/<tab>`, with `<tab>` one of `skills`, `agents`, `prompts`, `themes`. Folder settings SHALL match `/folder/:encodedCwd/settings/:page?/:sub?`; the second segment SHALL be read only for `library`. Switching tabs SHALL change the URL; `/settings/library` with no tab SHALL open Skills.

#### Scenario: Library tab deep link
- **WHEN** a client navigates directly to `/settings/library/prompts`
- **THEN** Settings › Extend › Library SHALL render with the Prompts tab selected
- **AND** the URL SHALL remain `/settings/library/prompts`

#### Scenario: Folder Library tab deep link
- **WHEN** a client navigates directly to `/folder/<encodedCwd>/settings/library/agents`
- **THEN** Folder settings › Library SHALL render with the Agents tab selected

#### Scenario: Second folder segment ignored elsewhere
- **WHEN** a client navigates directly to `/folder/<encodedCwd>/settings/session-cards/anything`
- **THEN** Folder settings › Session cards SHALL render and the trailing segment SHALL be ignored

## MODIFIED Requirements

### Requirement: Route-backed overlay container

A converted surface SHALL keep its URL as the addressing contract and SHALL choose its container as a rendering decision independent of that URL. On desktop a converted surface SHALL render in a `Dialog` over a scrim over a pinned background underlay. On mobile it SHALL render inside `MobileShell` at its declared depth.

A matched overlay SHALL NOT render any lower-priority branch **derived from the current location** — session detail, landing, or otherwise. Exactly one branch SHALL be derived from the URL at any time.

The launching route SHALL nevertheless remain visible behind the dialog, rendered as a **pinned background underlay** from a location source independent of `window.location`. The background path SHALL be captured at navigation time and frozen for the overlay's lifetime; on a cold load, where no background was captured, it SHALL be synthesized from `computeBackTarget` of the current route. The underlay SHALL be `aria-hidden`, outside the overlay's focus trap, and non-interactive, and its scroll position SHALL be retained for the overlay's lifetime.

Where the frozen background path ceases to be valid while the overlay is open (its session ended, its folder was removed), the underlay MAY render stale or empty state; dismissal SHALL still navigate to the launching route and resolve through the normal route-matching path.

The guarantee this requirement makes is about **dismissal**, not visibility: dismissing a converted surface SHALL return to the route that launched it.

The following surfaces SHALL be route-backed overlays. Page ids inside these patterns are governed by `settings-panel` and `directory-settings-page`; retired page ids `replace`-redirect to their new pages (see "Retired settings page ids redirect to their new pages"):

- `/settings/:page?/:sub?` (the second segment is read for `plugins`, `services` and `library`)
- `/folder/:cwd/settings/:page?/:sub?` (the page segment is optional; it defaults to `add-ons`; the second segment is read only for `library`; the legacy segment `packages` replace-redirects to `add-ons`)
- `/folder/:cwd/openspec/:changeName/:artifactId`
- `/folder/:cwd/view?path=`
- `/pi-view?url=`
- `/pi-resource?path=`
- `/tunnel-setup`

For each converted surface, the path, its deep link, its browser back button, and its `RouteDescriptor` depth SHALL be preserved exactly. Converting a container SHALL NOT require a change to any e2e `goto(...)` target or to any spec that names one of these paths.

`/folder/:cwd/openspec` (the kanban board) SHALL remain a full page; a board requires horizontal width that a dialog would constrain. `/session/:id/diff` and `/session/:id/editor` SHALL remain full routes and SHALL NOT be dialog-ised; they are read-while-working surfaces. `/pair` SHALL be untouched, as it branches before the router mounts and never enters it.

Dismissing a converted surface — backdrop click, `Esc`, or its close affordance — SHALL mean *leave this surface*, returning to the route that launched it. It SHALL NOT be specified as a single `history.back()` step: a surface that pushes history entries for its own internal navigation would otherwise land on its own earlier state with the container still open. The renderer SHALL unwind the surface's own pushed entries, or navigate directly to the tracked launching route. When no tracked predecessor exists (cold load), the target SHALL be resolved from the `RouteDescriptor` table.

#### Scenario: Settings deep link is unchanged by the container swap

- **WHEN** a client navigates directly to `/settings/security-overview` on a desktop viewport
- **THEN** the settings surface SHALL render at that URL
- **AND** the URL SHALL remain `/settings/security-overview`
- **AND** a direct load of the retired `/settings/security` SHALL `replace`-redirect to `/settings/security-overview`

#### Scenario: Opening settings from a session keeps the session visible behind it

- **GIVEN** the user is on `/session/abc` on a desktop viewport
- **WHEN** the user opens `/settings/appearance`
- **THEN** the settings surface SHALL render in a dialog over a scrim
- **AND** the session detail SHALL be rendered behind it as the pinned underlay, `aria-hidden` and non-interactive
- **AND** the session detail SHALL be derived from the frozen background path `/session/abc`, NOT from the current location

#### Scenario: Cold-loaded overlay synthesizes its underlay from the back target

- **GIVEN** no in-app navigation has occurred in this document
- **WHEN** the user loads `/settings/security-overview` directly
- **THEN** the settings surface SHALL render in a dialog over a scrim
- **AND** the underlay SHALL be rendered from `computeBackTarget("/settings/security-overview")`
- **AND** dismissal SHALL NOT be a no-op

#### Scenario: Dismissing settings returns to the launching route

- **GIVEN** the user opened `/settings/appearance` from `/session/abc`
- **WHEN** the user presses `Esc` (with the settings search box empty)
- **THEN** the URL SHALL return to `/session/abc`

#### Scenario: Dismissal leaves the surface even after internal navigation

- **GIVEN** the user opened `/settings/appearance` from `/session/abc`
- **AND** navigated within the surface to `/settings/plugins/x`, which pushes a history entry
- **WHEN** the user presses `Esc`
- **THEN** the surface SHALL be dismissed entirely
- **AND** the URL SHALL return to `/session/abc`, NOT to `/settings/appearance`

#### Scenario: Navigating to a route the overlay owns switches in place

- **GIVEN** the user opened `/settings/appearance` from `/session/abc`
- **WHEN** code inside the surface navigates to `/settings/remote-access`
- **THEN** the overlay container SHALL remain mounted rather than remounting
- **AND** the frozen background SHALL remain `/session/abc`
- **AND** state held by the surface SHALL survive the switch

#### Scenario: Navigating outside the overlay's ownership dismisses it

- **GIVEN** the user opened `/settings/appearance` from `/session/abc`
- **WHEN** code inside the surface navigates to `/session/def`
- **THEN** the overlay SHALL be dismissed, since the target is not a route it owns

#### Scenario: An in-overlay switch does not strand a live one-time code

- **GIVEN** a pairing surface holding a one-time code with a live TTL
- **WHEN** its empty state navigates to another page of the same overlay
- **THEN** the code SHALL NOT be discarded by a container remount

#### Scenario: Cold-loaded surface dismisses to its descriptor parent

- **GIVEN** a client navigates directly to `/settings/security-overview` with no tracked in-app predecessor
- **WHEN** the user dismisses the surface
- **THEN** the target SHALL be resolved from the `RouteDescriptor` table
- **AND** the dismissal SHALL NOT be a no-op

#### Scenario: A converted surface still resolves its declared depth

- **WHEN** `routeDepth` is evaluated for `/settings/security-overview`, `/settings/library/skills` and `/folder/CWD/view?path=README.md`
- **THEN** it SHALL return the same values as for any other settings page and as before the container swap

#### Scenario: The OpenSpec board stays a full page

- **WHEN** the user navigates to `/folder/CWD/openspec` on a desktop viewport
- **THEN** the kanban board SHALL render as a full page
- **AND** SHALL NOT be constrained to a dialog

#### Scenario: Tunnel setup dismisses back to settings

- **GIVEN** the user opened `/tunnel-setup` from `/settings/remote-access`
- **WHEN** the user dismisses the tunnel wizard
- **THEN** the URL SHALL return to `/settings/remote-access`
- **AND** the settings surface SHALL render there

#### Scenario: Route-backed surfaces replace rather than stack

- **GIVEN** the user opened `/tunnel-setup` from `/settings/remote-access`
- **WHEN** the tunnel surface is rendered
- **THEN** the settings surface SHALL NOT be mounted simultaneously
- **AND** exactly one route-backed overlay SHALL be mounted for the current URL

### Requirement: Nested overlay dismissal SHALL unwind without cycling

When a route-backed overlay is opened from another route-backed overlay of a different surface, the launching overlays SHALL form a stack. Returning to the top launcher's surface, whether by dismissal or by browser Back, SHALL consume that launcher and SHALL NOT record the overlay just left as a new launcher. Each dismissal SHALL unwind exactly one level. Dismissing the outermost overlay SHALL return to the base route captured when the first overlay opened. Dismissal SHALL NOT push a browser history entry. It SHALL pop history when the tracked predecessor is the dismissal target, and otherwise SHALL replace the current entry.

#### Scenario: Two dismissals leave both overlays without flipping

- **GIVEN** the user opened `/settings/remote-access` from `/session/abc`
- **AND** then opened `/tunnel-setup` from `/settings/remote-access`
- **WHEN** the user dismisses the tunnel wizard
- **THEN** the URL SHALL return to `/settings/remote-access`
- **WHEN** the user then dismisses settings
- **THEN** the URL SHALL return to `/session/abc`
- **AND** `/tunnel-setup` SHALL NOT be re-opened

#### Scenario: Returning into the launching overlay keeps the original underlay

- **GIVEN** the user opened `/settings/remote-access` from `/session/abc` and then `/tunnel-setup` from settings
- **WHEN** the user dismisses the tunnel wizard back to `/settings/remote-access`
- **THEN** the underlay beneath settings SHALL still render `/session/abc`

#### Scenario: Browser Back into the launcher consumes it

- **GIVEN** the user opened `/tunnel-setup` from `/settings/remote-access`, which was opened from `/session/abc`
- **WHEN** the user presses browser Back and lands on the settings surface
- **AND** then dismisses settings
- **THEN** the URL SHALL return to `/session/abc`

#### Scenario: Deeper nesting unwinds one level per dismiss

- **GIVEN** the chain `/session/abc` → `/settings/remote-access` → `/tunnel-setup` → `/pi-view?url=…`
- **WHEN** the user dismisses three times
- **THEN** the URLs SHALL be `/tunnel-setup`, then `/settings/remote-access`, then `/session/abc`

#### Scenario: Dismissal does not grow browser history

- **GIVEN** the tracked predecessor of the current overlay is the dismissal target
- **WHEN** the user dismisses the overlay
- **THEN** the dashboard SHALL pop history (`history.back()`) rather than push
- **AND** when the predecessor is anything else, the dashboard SHALL replace the current entry

### Requirement: A converted surface SHALL NOT silently discard unsaved edits

A route-backed overlay adds backdrop-click and `Esc` as dismissal gestures that a full-page route never had. When a converted surface holds unsaved edits, a dismissal gesture SHALL NOT discard them silently. The surface SHALL either prompt for confirmation or persist the edit.

#### Scenario: Backdrop click with unsaved edits prompts

- **GIVEN** the settings dialog is open on an editor page with unsaved changes
- **WHEN** the user clicks the backdrop
- **THEN** the user SHALL be prompted before the surface closes
- **AND** the edits SHALL NOT be discarded without that confirmation

#### Scenario: Confirming a discard returns to the launching route, not the card list

- **GIVEN** the user opened the settings surface from `/session/abc` and has unsaved changes
- **WHEN** the user dismisses it and confirms discarding the edits
- **THEN** the URL SHALL return to `/session/abc`
- **AND** SHALL NOT navigate to `/`

#### Scenario: Folder instructions editor is covered by the same guard

- **GIVEN** the user is on `/folder/<encodedCwd>/settings/agent-instructions` with unsaved changes
- **WHEN** the user dismisses the surface via backdrop or `Esc`
- **THEN** the user SHALL be prompted before the surface closes

#### Scenario: Escape with unsaved edits prompts

- **GIVEN** the settings dialog is open on an editor page with unsaved changes and the search box is empty
- **WHEN** the user presses `Esc`
- **THEN** the user SHALL be prompted before the surface closes

#### Scenario: Dismissal without unsaved edits does not prompt

- **GIVEN** the settings dialog is open with no unsaved changes and the search box is empty
- **WHEN** the user presses `Esc`
- **THEN** the surface SHALL close immediately with no prompt
