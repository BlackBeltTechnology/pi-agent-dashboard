## MODIFIED Requirements

### Requirement: File reference detection by extension

The linkifier SHALL detect bare file paths (no `:line` suffix) when the path ends in a generic file extension (`\.[A-Za-z][A-Za-z0-9]{0,15}`, no fixed allowlist) AND the path contains either a path separator OR a leading `./` / `../` segment. Any text or code extension SHALL be accepted on equal terms; the extension token MUST be captured in full (e.g. `.json` MUST NOT truncate to `.js`). Bare filenames with no separator (e.g. `README.md` or `Node.js` alone in prose) MUST NOT be detected. Tokens whose extension tail is all-numeric (e.g. `v1.2.3`) MUST NOT be detected.

The relative path grammar SHALL admit leading dot-directory segments (e.g. `.pi`, `.github`, `.config`) both as the leading segment when followed by a separator and as any interior segment, and SHALL admit one or more leading `../` parent-traversal segments. A relative path that begins with `..` MUST be detected as a relative file token (marked NOT absolute) and MUST NOT be re-captured as an absolute path by an interior `/`.

A path segment SHALL admit, besides ASCII word characters, `.` and `-`, the letters of the Latin-1 Supplement, Latin Extended-A/B, Greek and Cyrillic blocks (e.g. `á`, `ő`, `ü`, `ж`), so a segment such as `applikáció` does not cut the path short. Typographic punctuation (e.g. `“` `”`) SHALL NOT be admitted into a segment.

#### Scenario: relative path with separator
- **WHEN** tool output contains `wrote packages/client/src/foo.ts`
- **THEN** `packages/client/src/foo.ts` SHALL render as a clickable file link

#### Scenario: leading dot-slash
- **WHEN** tool output contains `./bar.tsx`
- **THEN** `./bar.tsx` SHALL render as a clickable file link

#### Scenario: json extension not truncated
- **WHEN** tool output contains `.pi/settings.json`
- **THEN** `.pi/settings.json` SHALL render as a single clickable file link with `path=".pi/settings.json"`
- **AND** no trailing `on` text token SHALL remain
- **AND** the leading `.` SHALL be part of the link

#### Scenario: leading dot-directory
- **WHEN** tool output contains `.github/workflows/ci.yml`
- **THEN** `.github/workflows/ci.yml` SHALL render as a clickable file link with `path=".github/workflows/ci.yml"` marked NOT absolute

#### Scenario: interior dot-directory
- **WHEN** tool output contains `a/.config/b.ts`
- **THEN** `a/.config/b.ts` SHALL render as a single clickable file link with `path="a/.config/b.ts"` marked NOT absolute
- **AND** no absolute link SHALL be rendered for `/.config/b.ts`

#### Scenario: multi-level parent traversal
- **WHEN** tool output contains `../../packages/server/src/cli.ts`
- **THEN** `../../packages/server/src/cli.ts` SHALL render as a single clickable file link with `path="../../packages/server/src/cli.ts"` marked NOT absolute
- **AND** the leading `..` SHALL NOT be dropped
- **AND** no absolute link SHALL be rendered for the interior `/...` tail

#### Scenario: unlisted text extension with separator
- **WHEN** tool output contains `wrote scripts/setup.lua and config/db.sql`
- **THEN** `scripts/setup.lua` SHALL render as a clickable file link with `path="scripts/setup.lua"`
- **AND** `config/db.sql` SHALL render as a clickable file link with `path="config/db.sql"`

#### Scenario: version string not detected
- **WHEN** tool output contains `installed v1.2.3 of foo`
- **THEN** no file link SHALL be rendered

#### Scenario: bare filename in prose not detected
- **WHEN** tool output contains `the Node.js runtime and README.md docs`
- **THEN** no file link SHALL be rendered for `Node.js` or `README.md`

#### Scenario: prose noise not detected
- **WHEN** tool output contains `decide and/or skip`
- **THEN** no file link SHALL be rendered for `and/or`

#### Scenario: accented segment links the whole relative path
- **WHEN** tool output contains `see applikáció/Mobil_Feladatlap_Ajanlat.md`
- **THEN** `applikáció/Mobil_Feladatlap_Ajanlat.md` SHALL render as one clickable file link marked NOT absolute

#### Scenario: typographic quotes stay outside the path
- **WHEN** tool output contains `see “docs/a.md”`
- **THEN** the file link SHALL have `path="docs/a.md"`

### Requirement: Absolute and file:// file reference detection

The linkifier SHALL detect absolute file references and render them as clickable file links whose stored path retains its root (no leading-segment stripping). Three forms MUST be recognised when the path ends in a recognised extension (optionally followed by a `:line` or `:line:col` suffix):

- POSIX absolute paths beginning with `/` (e.g. `/Users/me/app.ts`).
- `file://` and `file:///` URIs (e.g. `file:///Users/me/app.ts`), whose path payload SHALL be decoded to a native absolute path (percent-decoding applied) and the `file://` scheme removed before the token is emitted.
- Windows drive-absolute paths (e.g. `C:\src\app.ts` or `C:/src/app.ts`).

A POSIX absolute path SHALL be detected only where its leading `/` is not glued to a preceding word character (ASCII or non-ASCII), `.` or `-`; such a `/` is an interior separator, and the text after it MUST NOT be emitted as a root-absolute token.

Each absolute file token MUST be marked absolute so downstream resolution skips the cwd join. The `file:` scheme MUST still be rejected for URL (anchor) detection; only its file-path payload is captured as a file token.

#### Scenario: bare absolute POSIX path
- **WHEN** tool output contains `see /Users/me/app.ts for details`
- **THEN** `/Users/me/app.ts` SHALL render as a clickable file link with `path="/Users/me/app.ts"` marked absolute
- **AND** the leading `/` SHALL be part of the link, not stripped into preceding text

#### Scenario: file URI decoded to native path
- **WHEN** tool output contains `file:///Users/me/my%20app.ts`
- **THEN** a clickable file link SHALL render with `path="/Users/me/my app.ts"` marked absolute
- **AND** no anchor (URL) element SHALL be rendered for the `file://` token

#### Scenario: absolute path with line:col
- **WHEN** tool output contains `/Users/me/app.ts:42:7: error`
- **THEN** a clickable file link SHALL render with `path="/Users/me/app.ts"`, `line=42`, `col=7`, marked absolute

#### Scenario: Windows drive path
- **WHEN** tool output contains `C:\src\app.ts:10`
- **THEN** a clickable file link SHALL render with `path="C:\src\app.ts"`, `line=10`, marked absolute
- **AND** the drive-letter colon SHALL NOT be parsed as a line separator

#### Scenario: tail after an unlinkable segment is not read as root-absolute
- **WHEN** tool output contains `Ajánlatok/Offline Feladatlap kezelő mobil applikáció/Mobil_Feladatlap_Ajanlat.md`
- **THEN** no file link SHALL have `path="/Mobil_Feladatlap_Ajanlat.md"`
- **AND** no file link derived from that text SHALL be marked absolute

#### Scenario: accented absolute path
- **WHEN** tool output contains `open /Users/róbert/Ajánlatok/terv.md now`
- **THEN** `/Users/róbert/Ajánlatok/terv.md` SHALL render as one clickable file link marked absolute
