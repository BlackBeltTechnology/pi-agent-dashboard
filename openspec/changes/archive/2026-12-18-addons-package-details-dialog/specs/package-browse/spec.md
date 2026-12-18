# Spec Delta

## ADDED Requirements

### Requirement: A Browse row SHALL open the package details form

On every surface that renders `PackageBrowser`, a click anywhere on the line of a Recommended, "Popular on npm" or search-result row (icon, title, marks, description), outside its own controls, SHALL open the package details form for that package (capability `package-details`). The row's controls, including its install control, Cancel, help tip and overflow menu, SHALL keep their own action and SHALL NOT open the form.

#### Scenario: Click a Recommended row
- **WHEN** the user clicks the description of the Recommended row `pi-dashboard-openspec-pipeline`
- **THEN** the package details form opens for `@blackbelt-technology/pi-dashboard-openspec-pipeline`

#### Scenario: Click a row's Install
- **WHEN** the user clicks Install on a Browse row
- **THEN** the package details form does not open

#### Scenario: npm row name
- **WHEN** the user clicks the name of the "Popular on npm" row `@dietrichgebert/ponytail`
- **THEN** the package details form opens, and no README is fetched

### Requirement: Browse rows SHALL open the details form from the keyboard

The row title SHALL be a real button that opens the form with Enter or Space and shows a visible focus ring. It SHALL be the row's only added tab stop. The row SHALL show a pointer cursor and a hover background over its clickable line, and its closed controls SHALL stay below the pinned search bar while the list scrolls.

#### Scenario: Keyboard
- **WHEN** the user tabs to a row title and presses Enter
- **THEN** the package details form opens for that row's package

#### Scenario: Pinned search stays on top
- **WHEN** the user scrolls the Browse list under the pinned search bar
- **THEN** no closed row control paints over the search bar or the type chips

#### Scenario: Open menu stays on top
- **WHEN** the user opens a row's overflow menu or help tip
- **THEN** it paints above the rows below it and takes its own clicks

## REMOVED Requirements

### Requirement: README preview for packages
**Reason**: The README rendered inside the dashboard breaks on relative images and links, which most READMEs use. The user chose a canonical details form that links out to npm and the repository instead.
**Migration**: A Browse row opens the package details form ("A Browse row SHALL open the package details form", capability `package-details`). Its npm and Repository links open the README where it renders correctly.
