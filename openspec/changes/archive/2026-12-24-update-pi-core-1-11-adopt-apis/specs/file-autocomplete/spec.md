## MODIFIED Requirements

### Requirement: File autocomplete selection
When the user selects a file from the dropdown, the system SHALL replace the `@query` text with the plain path, without the `@`, because pi 1.11.0's file tools take a leading `@` as part of the name. A file whose path starts with `!` or `@` SHALL be inserted as `./<path>`, so it never reads as a shell command and every pi version opens the right file. In a `/view` command, whose file argument needs the `@`, the file SHALL be inserted as `@<path>`, without `./`. A selected directory SHALL keep its leading `@`, so completion continues inside it, also when a folder name itself contains `@` (a space or quote in a folder name still ends completion, as before); selecting a file there SHALL then replace the whole `@` text. A space SHALL be appended after file selections. No space SHALL be appended after directory selections.

#### Scenario: Select a file
- **WHEN** the user selects `src/server/db.ts` from the dropdown while input contains `@src/ser`
- **THEN** the input SHALL contain `src/server/db.ts ` (no `@`, with trailing space)

#### Scenario: Select a directory
- **WHEN** the user selects `src/server/` from the dropdown
- **THEN** the input SHALL contain `@src/server/` (no trailing space, allowing continued completion)

#### Scenario: Select a file after a directory
- **GIVEN** the input contains `see @src/server/` after a directory selection
- **WHEN** the user selects `src/server/db.ts`
- **THEN** the input SHALL contain `see src/server/db.ts `

#### Scenario: Continue inside a folder whose name starts with @
- **GIVEN** the user selected the directory `@types/`, so the input contains `@@types/`
- **WHEN** the user types `glo` and selects `@types/global.d.ts`
- **THEN** the dropdown SHALL have stayed open with the query `@types/glo`, and the input SHALL contain `./@types/global.d.ts `

#### Scenario: Select a file for the view command
- **WHEN** the input contains `/view @src/ser` and the user selects `src/server/db.ts`
- **THEN** the input SHALL contain `/view @src/server/db.ts `

#### Scenario: File name starting with an exclamation mark
- **WHEN** the user selects the file `!notes.md` in an otherwise empty input
- **THEN** the input SHALL contain `./!notes.md `
