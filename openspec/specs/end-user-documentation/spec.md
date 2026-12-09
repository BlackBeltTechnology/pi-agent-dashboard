# end-user-documentation Specification

## Purpose
End-user guide for pi-dashboard at `pi-dashboard.dev/docs/`: a static Astro + Starlight app (`packages/docs-site`) composed into the Pages artifact, skinned with the site's tokens and theme choice, searchable, CSP-hardened, and driven by one feature registry that also defines the reproducible, theme-aware screenshots captured from synthetic fixtures.

## Requirements

### Requirement: Categorized navigable docs surface at /docs
The repository SHALL provide end-user documentation as a private workspace package `packages/docs-site/` built with Astro and `@astrojs/starlight` (`output: "static"`, `base: "/docs"`). It SHALL have a category sidebar, a per-page table of contents, and prev/next navigation. Pages SHALL be authored in Markdown/MDX and SHALL build statically with no server. The package SHALL NOT add a framework, dependency, or build step to `site/` (the landing page, `site/build.mjs`).

#### Scenario: User browses docs by category
- **GIVEN** the built docs output
- **WHEN** a user opens `/docs/`
- **THEN** a docs landing page SHALL render with links to every category
- **AND** the sidebar SHALL list, in this order, the categories Getting Started, Your Sessions, Chat & Prompts, Tools, Flows & Subagents, Git & Workspaces, OpenSpec & Packages, Mobile, Sharing & Settings

#### Scenario: Feature pages are navigable
- **GIVEN** the built docs output
- **WHEN** a user opens any main feature page
- **THEN** it SHALL render an on-page table of contents with at least one entry
- **AND** it SHALL render a next link unless it is last in sidebar order, and a prev link unless it is first

#### Scenario: Landing page stays framework-free
- **WHEN** `cd site && npm run build` runs
- **THEN** it SHALL succeed without building or reading `packages/docs-site`
- **AND** `site/package.json` SHALL declare no dependencies

### Requirement: Docs share the site theme and theme choice
The docs SHALL be skinned by one stylesheet that maps the site's token values (the set lifted from `packages/client/src/index.css`) onto Starlight's `--sl-*` tokens for both light and dark, with the site's fonts. Before first paint, the docs SHALL resolve their theme from, and on every change SHALL write back to, the site's `localStorage['pi-theme']` (`system | light | dark`).

#### Scenario: Theme choice carries from landing page to docs
- **GIVEN** `localStorage['pi-theme']` is `light`
- **WHEN** a docs page loads
- **THEN** `<html data-theme>` SHALL be `light` before first paint

#### Scenario: Theme choice in docs carries back
- **WHEN** the reader selects dark in the docs theme control
- **THEN** `localStorage['pi-theme']` SHALL become `dark`

### Requirement: Docs are searchable at launch
The docs SHALL ship Starlight's Pagefind full-text search, with the index built statically at docs build time and no runtime server dependency. The search UI SHALL inherit the mapped theme tokens.

#### Scenario: User searches for a feature
- **GIVEN** the built docs output served as static files
- **WHEN** a user searches for a documented feature's title
- **THEN** that feature's page SHALL appear in the results
- **AND** every network request issued after the search input SHALL be a static-file fetch under `/docs/`, with no search API request

### Requirement: Docs pages carry a build-checked CSP
Every built docs page SHALL carry a Content-Security-Policy meta element as the first child of `<head>`. It SHALL allow scripts only from `'self'` plus the SHA-256 hashes of inline scripts listed in a committed allowlist (with `'wasm-unsafe-eval'` for search). Page-loaded resources SHALL come only from the site's own origin or, for stylesheets and fonts, the Google Fonts hosts; navigation and metadata links are not resources. The docs build SHALL fail on any violation.

#### Scenario: New inline script fails the build until allowlisted
- **WHEN** a docs page gains an inline script whose hash is not in the committed allowlist
- **THEN** the docs build SHALL exit non-zero naming the page and the hash

#### Scenario: Third-party resource fails the build
- **WHEN** a docs page loads a script, image, or stylesheet from a third-party origin other than the Google Fonts hosts
- **THEN** the docs build SHALL exit non-zero naming the page and the URL
- **AND** an `<a href>` to a third-party origin SHALL NOT fail the build

#### Scenario: Built pages run without CSP violations
- **GIVEN** the built docs served as static files
- **WHEN** a browser loads a docs page, toggles the theme, and runs a search
- **THEN** no CSP violation SHALL be reported

### Requirement: Feature registry is single source of truth for docs and screenshots
`packages/docs-site/src/docs-registry.ts` SHALL declare a hierarchical tree of categories, main features, sub-features, and typed capture targets (`view | component | dialog`). A target MAY declare a captioned walk. Each feature SHALL reference at least one source OpenSpec capability. The registry SHALL drive the docs sidebar and page set AND the recorded-frame capture set through one shared flattening helper. `site/design-scratch/shots/scenarios.ts` SHALL be removed.

#### Scenario: Adding a feature extends docs and shots together
- **WHEN** a main `FeatureNode` with capture targets is added to the registry, along with its MDX page
- **THEN** its page SHALL appear in the sidebar under its category
- **AND** its targets SHALL be in the capture target list used by the next capture run

#### Scenario: Registry is validated
- **WHEN** the registry test runs
- **THEN** it SHALL fail on a duplicate target name, a `component`/`dialog` target without `testid`, a `dialog` target without `openVia`, a feature with an empty `specs` list, a referenced capability with no directory under `openspec/specs/`, a main feature without an MDX page, or a category MDX page without a main feature (the `/docs/` landing page `index.mdx` is exempt)

#### Scenario: Only user-facing features documented
- **WHEN** the registry test runs
- **THEN** it SHALL fail if any feature references a capability in the registry's exported `INTERNAL_CAPABILITIES` denylist (which includes `ws-ping-pong` and `meta-json-session-cache`) or matching `*-decomposition`

### Requirement: Screenshots are theme-aware and include cutouts
Each target SHALL be recorded in dark and light for each of its viewports (default desktop and mobile). `view` targets SHALL show the whole viewport frame. `component` and `dialog` targets SHALL show the frame cropped to the element found via `getByTestId(testid)`, using its recorded bounding box. `dialog` targets SHALL first run their `openVia` steps.

#### Scenario: Dialog cutout captured
- **WHEN** a target is `kind: "dialog"` with `openVia` steps and a `testid`
- **THEN** the pipeline SHALL run the steps, then record a frame together with the element's bounding box
- **AND** the docs SHALL display only that element's region of the frame

### Requirement: Reproducible frame capture from synthetic fixtures
The package's `capture` script SHALL record every registry target as frames against a docker e2e harness instance that it boots and tears down itself. That instance SHALL be seeded only with fixtures committed under `packages/docs-site/capture/fixtures/`, with the plugins its registry targets need enabled. Capture SHALL be deterministic-enough (fixed clock, no motion) and SHALL fail on an unreachable target. Recorded frames SHALL be committed through Git LFS.

#### Scenario: Two runs capture the same targets
- **WHEN** the capture runs twice with no code change
- **THEN** both runs SHALL write the identical set of frame paths
- **AND** both runs SHALL report the identical relative-time label text for the same fixture session (fixed clock)

#### Scenario: No real session data
- **WHEN** the seed and capture steps run
- **THEN** no file under the host's `~/.pi` SHALL be read
- **AND** before any frame is written, the set of session ids in the harness's transcript store SHALL equal the ids of the active seed profile's fixture manifest, or the run SHALL exit non-zero

#### Scenario: Capture never touches a shared harness
- **GIVEN** an e2e harness is running for this worktree and the Docker daemon has capacity for a second instance
- **WHEN** the capture runs
- **THEN** it SHALL seed and capture against its own separately named harness instance
- **AND** the running e2e harness's session store SHALL be unchanged
- **AND** when the launcher refuses a second instance for capacity, the capture SHALL exit non-zero without seeding any harness

#### Scenario: Unreachable target fails the run
- **WHEN** a target's `testid` never becomes visible
- **THEN** no frame SHALL be written for it
- **AND** the coverage report SHALL list it MISSING and the run SHALL exit non-zero

#### Scenario: Plugin page target is reachable
- **WHEN** the registry contains a target on a plugin-contributed page
- **THEN** the seeded harness SHALL have that plugin enabled, so the target is captured rather than reported MISSING

#### Scenario: Every bundled plugin page is enabled or excluded
- **WHEN** the registry test runs
- **THEN** it SHALL fail for any bundled plugin that contributes a user-facing page and is neither enabled for capture nor listed as excluded with a reason (for example macOS-only or requiring an external identity provider)

#### Scenario: Failed capture keeps the last good frames
- **WHEN** a capture run fails (MISSING target, session-id mismatch, scrub check, or size check)
- **THEN** the published frame tree and the frame manifest SHALL be byte-identical to before the run

### Requirement: Docs show the frame matching the active theme
Docs pages SHALL show captures through a component that requires `alt` text, resolves its frames from the registry and frame manifest, and needs no client JavaScript to show a still frame. A feature MAY declare no capture targets (text-only page). Docs pages SHALL NOT reference PNG screenshots.

#### Scenario: Frame swaps with docs theme
- **WHEN** a reader switches the docs theme
- **THEN** each capture SHALL show only the frame matching `<html data-theme>`

#### Scenario: Unknown or incomplete capture fails the build
- **WHEN** a page uses a capture with a name not in the registry, or a theme/viewport frame of that target is missing from the frame manifest
- **THEN** the docs build SHALL fail naming the page and the capture

#### Scenario: Still frame without JavaScript
- **WHEN** a page with a still capture is rendered with JavaScript disabled
- **THEN** the frame matching the active theme SHALL be visible

#### Scenario: Docs build without hydrated frames
- **WHEN** the docs are built in a checkout where frame LFS objects are not hydrated
- **THEN** the build and the default test lane SHALL succeed, and only the frame check SHALL report the pointers

#### Scenario: Viewport variant chosen without JavaScript
- **WHEN** a capture has desktop and mobile frames and the page is shown on a narrow screen with JavaScript disabled
- **THEN** the mobile frame SHALL be shown and the desktop frame hidden; on a wide screen the reverse

### Requirement: Registry covers the user-facing source inventory
An inventory check SHALL derive the inventory of user-facing screens from the dashboard source: client routes (including routes declared through the router's hooks and components), dialogs, settings sections, plugin pages and slash commands. It SHALL report every inventory item that no registry target covers and that is not listed, with a reason, in a committed exclusion list.

#### Scenario: New dialog without docs is reported
- **WHEN** a new user-facing dialog is added to the client and no registry target or exclusion entry refers to it
- **THEN** the inventory check SHALL exit non-zero listing that dialog

#### Scenario: Excluded item is not reported
- **WHEN** an inventory item is listed in the exclusion list with a reason
- **THEN** the inventory check SHALL not report it

### Requirement: Registry covers the curated feature list
Every bullet in `docs/user-features.md` SHALL be mapped, in a committed mapping, to a registry feature or to an exclusion with a reason. The inventory check SHALL report unmapped bullets and mappings to bullets that no longer exist.

#### Scenario: New bullet is reported
- **WHEN** a bullet is added to `docs/user-features.md` without a mapping
- **THEN** the inventory check SHALL exit non-zero listing the bullet

#### Scenario: Stale mapping is reported
- **WHEN** a mapping refers to a bullet text no longer present in `docs/user-features.md`
- **THEN** the inventory check SHALL exit non-zero listing the stale mapping

### Requirement: Every registry feature has a page
Every main feature in the registry SHALL have a docs page, including features with no animated walk yet. Such a page SHALL show a still frame for each of its capture targets, or no capture when the feature declares none.

#### Scenario: Feature without walk still documented
- **WHEN** the docs are built
- **THEN** every main registry feature SHALL have a reachable page under its category
