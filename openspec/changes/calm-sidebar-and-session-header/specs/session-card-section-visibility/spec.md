# Spec Delta

## MODIFIED Requirements

### Requirement: Session cards page shows a live preview

The Session cards page SHALL show a "Live preview" in Settings and in Folder settings, laid out by the width the page itself gets (not by the window width):
- **wide page** (1000 px and wider): the preview SHALL sit beside the rows at full card scale;
- **medium page** (780 px up to but excluding 1000 px): the preview SHALL sit beside the rows at a smaller scale than a real card;
- **narrow page** (below 780 px): the preview SHALL sit above the rows in a collapsible "Live preview" section.

When the preview sits beside the rows, the rows column SHALL be at least as wide as the preview column, the preview SHALL never sit beside the rows while the page is narrower than 780 px, and the collapse control SHALL never show while the page is 780 px or wider. Beside the rows the preview SHALL stay in view while the rows scroll, SHALL have an opaque background, SHALL never be taller than the visible scroll area (its own content scrolls instead), and SHALL NOT cover any row, label, help icon or switch at any page width. It SHALL render the real folder card with one live session card plus ended sessions (so the folder's ended-sessions part shows), filled with example data, labelled "Global · example data" (Normal tab), "Focus mode · example data" (Focus mode tab) or "As in <folder> · example data" (Folder settings). The preview SHALL follow the visibility of the selected tab including unsaved draft changes: the Normal tab and the Folder settings page with Focus treated as off, the Focus mode tab with Focus treated as on using the tab's profile draft and the Normal tab's draft for rows that follow Normal. It SHALL render the design of the selected tab: the standard design on the Normal tab and in Folder settings, the Focus design on the Focus mode tab, there with one selected and one unselected live session, both with an attached change, and with the row controls visible, so that every row can outline its part. It SHALL NOT show "Waiting on you" or any real session. It SHALL update on every change and SHALL NOT be interactive.

#### Scenario: Preview follows a switch

- **GIVEN** the global Session cards page on the Normal tab
- **WHEN** the user switches "Git row" off in the Folder card group, without saving
- **THEN** the preview's folder card SHALL stop showing its branch

#### Scenario: Preview shows the folder's view

- **GIVEN** Folder settings for `pi-agent-dashboard` on Session cards
- **WHEN** the user sets "Git row" to Hide
- **THEN** the preview SHALL stop showing the branch, labelled "As in pi-agent-dashboard · example data"

#### Scenario: Normal preview ignores Focus

- **GIVEN** Focus mode on with the built-in profile and global `git` visible
- **WHEN** the Normal tab renders
- **THEN** the preview's session card SHALL show its git part

#### Scenario: Focus tab previews the profile

- **GIVEN** Focus mode off
- **WHEN** the user selects the Focus mode tab and switches "Tags strip" off, without saving
- **THEN** the preview SHALL render the Focus design without tags, labelled "Focus mode · example data"
- **AND** the sidebar SHALL NOT change

#### Scenario: Wide folder page shows a full-size preview

- **GIVEN** a 1600 px window with Folder settings open on Session cards (page about 1072 px wide)
- **WHEN** the page renders
- **THEN** the preview SHALL sit beside the rows at full card scale
- **AND** the rows column SHALL be at least as wide as the preview column

#### Scenario: Preview sits beside the rows

- **GIVEN** the global Session cards page in the 880 px Settings column (page about 816 px wide)
- **WHEN** the page renders
- **THEN** the preview SHALL sit beside the rows at a smaller scale than a real card

#### Scenario: Narrow page stacks the preview whatever the window width

- **GIVEN** a window wider than 1024 px whose Session cards page is under 780 px wide
- **WHEN** the page renders
- **THEN** the preview SHALL sit above the rows in a collapsible "Live preview" section

#### Scenario: Settings at a 1024 px window stacks the preview

- **GIVEN** a 1024 px window with Settings › Session cards open (page about 702 px wide)
- **WHEN** the page renders
- **THEN** the preview SHALL sit above the rows in a collapsible "Live preview" section

#### Scenario: Collapsed preview reappears when the page widens

- **GIVEN** a narrow page with "Live preview" collapsed
- **WHEN** the page widens to 780 px or more
- **THEN** the preview SHALL be shown beside the rows with no collapse control

#### Scenario: Preview collapses on a narrow window

- **GIVEN** a narrow page (below 780 px, whatever the window width)
- **WHEN** the user collapses "Live preview"
- **THEN** the preview SHALL be hidden and the rows SHALL stay visible

#### Scenario: Preview never covers a row (#1326)

- **GIVEN** the Session cards page at a window width of 900, 1023, 1024, 1060 or 1600 px, in Settings or in Folder settings
- **WHEN** the user scrolls each row switch into view in turn, down to the last row
- **THEN** no row switch SHALL have the preview as the topmost element at its own centre point
- **AND** the preview SHALL be no taller than the visible scroll area

### Requirement: Session cards tabs buffer into the Settings draft

Edits on both tabs of the global Session cards page SHALL be Settings draft changes attributed to the Session cards page. They SHALL survive switching tabs and Settings pages, count in the Save Bar, mark the Session cards rail item dirty, and be written by Save and reverted by Discard with any other unsaved Settings change.

#### Scenario: Edits survive a page switch

- **GIVEN** the user switched "Git row" off on the Normal tab and switched "Tags strip" off on the Focus mode tab, without saving
- **WHEN** the user opens another Settings page and comes back
- **THEN** both changes SHALL still be shown and counted in the Save Bar

#### Scenario: Save writes both tabs

- **GIVEN** unsaved changes on both tabs
- **WHEN** the user activates Save in the Save Bar
- **THEN** the global visibility change and the focus profile change SHALL both be written and the Session cards dirty dot SHALL clear

#### Scenario: Discard reverts both tabs

- **GIVEN** unsaved changes on both tabs
- **WHEN** the user activates Discard in the Save Bar
- **THEN** both tabs' rows and the preview SHALL show the stored values again
