# addons-feature-catalog — delta

## MODIFIED Requirements

### Requirement: The Add-ons page SHALL have Installed, Updates and Discover tabs

The Updates tab SHALL list every feature with an available update plus pi core (only while `bundleImmutable`, see `dashboard-starter-identity`, is `false`), each with an Update action and a "What's new" link where a changelog exists, and one "Update all" that enqueues one job per updatable package part plus pi core in the server package queue; the package jobs reload sessions once when the queue drains, and pi core keeps its own runtime swap. The Discover tab, labelled "Browse", SHALL hold the Browse layout of `package-browse`: one pinned search over recommended and npm packages with type chips, compact recommended rows, popular npm packages and a folded install-from-source section. Tab labels SHALL show the installed feature count and the count of listed updates. The selected tab SHALL be addressable by the `tab` URL query (`installed` | `updates` | `discover`) so it survives reload; an unknown value SHALL select Installed.

#### Scenario: Update all
- **GIVEN** three package parts (in two features) and pi core have updates
- **WHEN** the user clicks "Update all"
- **THEN** four jobs SHALL be queued in the server package queue and run in order
- **AND** the three package jobs SHALL cause one session reload when the queue drains, and the pi core update its own runtime swap

#### Scenario: Tab survives reload
- **WHEN** the user opens the Browse tab and reloads
- **THEN** the Browse tab SHALL be selected

#### Scenario: Unknown tab value
- **WHEN** the page opens with `?tab=bogus`
- **THEN** the Installed tab SHALL be selected

#### Scenario: Browse opens on search
- **WHEN** the user opens the Browse tab
- **THEN** the search box over recommended and npm packages is the first control under the tabs

#### Scenario: Pi core left out without a mutable install
- **GIVEN** pi core is the only item with an update and `bundleImmutable` is `true`
- **WHEN** the Add-ons page renders
- **THEN** pi core SHALL NOT be listed or counted as an update

#### Scenario: No false "up to date" while immutability is unknown
- **GIVEN** `bundleImmutable` is not yet known and no add-on has an update
- **WHEN** the user opens the Updates tab by URL
- **THEN** the tab SHALL NOT state that everything is up to date
