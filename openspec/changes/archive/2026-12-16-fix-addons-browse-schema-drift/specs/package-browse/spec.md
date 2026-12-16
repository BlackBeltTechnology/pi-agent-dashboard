# Spec Delta

## MODIFIED Requirements

### Requirement: Recommended SHALL be compact on Browse
"Recommended for this dashboard" SHALL show at most 6 one-line rows of the entries `addons-hub` lets it list: missing strongly-suggested first, then other missing, then folder-only or activatable ones. A "Show all N" control SHALL reveal the rest, and an "Install" menu in the section header SHALL offer "Install suggested" (every missing strongly-suggested entry) and "Install all missing" (every missing entry), whether or not the list is expanded.

#### Scenario: First view
- **GIVEN** 39 recommended packages, 5 of them strongly suggested and missing
- **WHEN** Browse opens
- **THEN** 6 rows show, the 5 missing suggested first, followed by "Show all 39 recommended"

#### Scenario: Install the suggested set
- **WHEN** the user opens the Install menu and picks "Install suggested"
- **THEN** 5 install jobs are queued and their rows show Installing… or Queued
