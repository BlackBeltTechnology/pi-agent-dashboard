# Spec Delta

## MODIFIED Requirements

### Requirement: Installed tab renders unified package list

The Pi Resources view's "Installed" (Resources) tab SHALL render packages using the shared `<InstalledPackagesList>` component alongside the loose-resource tree from `<MergedScopeSection>`.

The tab SHALL contain, for each scope (Local and Global), in vertical order:

1. A loose Skills / Extensions / Prompts tree showing resources that exist on disk but are NOT contributed by any installed package (rendered by `<MergedScopeSection>`).
2. A "Packages" sub-heading followed by `<InstalledPackagesList scope=<scope> cwd=<view's cwd or undefined> />`.

The loose section SHALL preserve its tree rendering. The Packages section SHALL render rich rows (`<PackageRow>`) consistent with Settings → Packages.

Each rich row SHALL:

- Display version, update badge, progress, errors, and source-type badge identically to Settings.
- Expose `Update`, `Uninstall`, `Package details`, and (when applicable) `Move →` actions. `Package details` opens the package details form (capability `package-details`) for the installed package; no README is fetched or rendered.
- Provide an expand-chevron that reveals an inline tree of skills / extensions / prompts contributed by this package, populated from `usePiResources` data via the `containedResources` prop.

#### Scenario: Local packages render as rich rows
- **WHEN** the user opens Pi Resources for `/abs/cwd`
- **AND** `/abs/cwd/.pi/settings.json` lists 2 packages
- **THEN** the Local section's "Packages" sub-heading SHALL be followed by an `<InstalledPackagesList scope="local" cwd="/abs/cwd">` rendering 2 rich rows
- **AND** each row SHALL show version, update badge, and the action buttons

#### Scenario: Package details opens the package details form
- **WHEN** the user chooses `Package details` on the rich row of an installed `npm:` package
- **THEN** the package details form opens for that package with its install path and installed version
- **AND** no request to `/api/packages/readme` is made

#### Scenario: Loose resources still render as tree
- **GIVEN** `/abs/cwd/.pi/skills/foo/SKILL.md` exists but `foo` is not contributed by any installed package
- **THEN** the Local section's loose Skills group SHALL list `foo`
- **AND** `foo` SHALL NOT appear inside any package row's expand tree

#### Scenario: Expanding a package reveals contained resources
- **GIVEN** `pi-flows` package contributes 1 skill, 2 extensions, 1 prompt
- **WHEN** the user clicks the row's expand chevron
- **THEN** an inline tree SHALL render listing those 4 resources, grouped by type
- **AND** clicking a leaf SHALL navigate to the resource's file preview
