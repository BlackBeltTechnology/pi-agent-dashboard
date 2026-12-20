# package-search Specification

## Purpose

Lets the dashboard search npm for pi packages and read their READMEs by proxying both through the server, so the browser needs no direct npm access.

## Requirements

### Requirement: Server proxies npm search for pi packages
The server SHALL expose `GET /api/packages/search` that proxies search requests to the npm registry filtered by `keywords:pi-package`. The endpoint SHALL accept `q` (search text) and `type` (extension/skill/theme/prompt) query parameters. Results SHALL be cached server-side with a 5-minute TTL.

#### Scenario: Search with query
- **WHEN** client sends `GET /api/packages/search?q=doom`
- **THEN** server queries `registry.npmjs.org/-/v1/search?text=keywords:pi-package+doom` and returns the results as JSON

#### Scenario: Filter by type
- **WHEN** client sends `GET /api/packages/search?q=&type=extension`
- **THEN** server returns only packages whose npm keywords include `extension` or `pi-extension`

#### Scenario: Cache hit
- **WHEN** the same search was performed less than 5 minutes ago
- **THEN** server returns cached results without querying npm

### Requirement: Server proxies package README
The server SHALL expose `GET /api/packages/readme?pkg=<name>` that fetches the package manifest from npm and returns the `readme` field.

#### Scenario: Fetch README
- **WHEN** client sends `GET /api/packages/readme?pkg=pi-doom`
- **THEN** server fetches `registry.npmjs.org/pi-doom` and returns `{ readme: "..." }`

#### Scenario: Package not found
- **WHEN** the package does not exist on npm
- **THEN** server returns 404 with an error message

### Requirement: Search can target dashboard plugins

`GET /api/packages/search` SHALL accept `type=dashboard-plugin`. For that type the server SHALL query npm with `keywords:pi-dashboard-plugin` (plus the search text) instead of `keywords:pi-package`, and the type post-filter SHALL map the keyword `pi-dashboard-plugin` to `dashboard-plugin`. Other types SHALL keep the existing keyword and post-filter. Results SHALL share the existing 5-minute cache, keyed by type and query.

#### Scenario: Plugin search
- **WHEN** a client sends `GET /api/packages/search?q=quota&type=dashboard-plugin`
- **THEN** the server SHALL query `registry.npmjs.org/-/v1/search?text=keywords:pi-dashboard-plugin+quota`
- **AND** every returned package whose keywords include `pi-dashboard-plugin` SHALL be in the response with `types` containing `dashboard-plugin`

#### Scenario: Default search unchanged
- **WHEN** a client sends `GET /api/packages/search?q=doom`
- **THEN** the server SHALL still query `keywords:pi-package+doom`

### Requirement: First-party plugins carry the search keyword

Every first-party plugin package that is not a fixture SHALL list `pi-dashboard-plugin` in its `package.json` `keywords`.

#### Scenario: First-party plugins are findable
- **WHEN** the repository's plugin packages are inspected
- **THEN** every package declaring a plugin manifest and not marked `fixture: true` SHALL list `pi-dashboard-plugin` in `keywords`

### Requirement: Server proxies package metadata

The server SHALL expose `GET /api/packages/meta?pkg=<name>` returning, for the npm package's latest version and each only when npm has a value: `description`, `version`, `license`, `repository` as `{ url, directory? }`, `homepage`, `bugs` as a URL string, `skills` (named skill ids from the `pi` manifest), and `parts` (`extension`, `skills`, `prompts`, `themes` from the `pi` manifest; `dashboard-ui` when its keywords include `pi-dashboard-plugin`).

#### Scenario: Monorepo package
- **WHEN** the client sends `GET /api/packages/meta?pkg=@blackbelt-technology/pi-dashboard-openspec-pipeline`
- **THEN** the response carries `license: "MIT"`, `repository: { url: "git+https://github.com/BlackBeltTechnology/pi-agent-dashboard.git", directory: "packages/openspec-pipeline" }`, `bugs: "https://github.com/BlackBeltTechnology/pi-agent-dashboard/issues"` and `parts: ["skills"]`

#### Scenario: String forms
- **GIVEN** npm reports `repository: "github:o/r"` and `bugs: { url: "https://github.com/o/r/issues" }`
- **WHEN** the client requests its metadata
- **THEN** the response carries `repository: { url: "github:o/r" }` and `bugs: "https://github.com/o/r/issues"`

#### Scenario: Dashboard plugin
- **GIVEN** a package whose keywords include `pi-dashboard-plugin` and whose `pi` manifest lists skills
- **WHEN** the client requests its metadata
- **THEN** `parts` contains `dashboard-ui` and `skills`

### Requirement: Package metadata requests SHALL validate the name and report failures

A `pkg` that is missing or is not a valid npm package name (URL-safe characters including the legacy `!'()*`, no leading `.` or `_`, an optional `@scope/` prefix, at most 214 characters; legacy upper case allowed) SHALL get 400 without contacting npm. An unknown package SHALL get 404. An unreachable or failing registry SHALL get 502. Responses SHALL use the same `{ success, data }` / `{ success: false, error }` envelope as the other package routes.

#### Scenario: Invalid name
- **WHEN** the client sends `GET /api/packages/meta?pkg=../../etc`
- **THEN** the server returns 400 and makes no request to npm

#### Scenario: Unknown package
- **WHEN** the package does not exist on npm
- **THEN** the server returns 404 with an error message

#### Scenario: Registry unreachable
- **GIVEN** the npm registry cannot be reached
- **WHEN** the client sends `GET /api/packages/meta?pkg=pi-flows`
- **THEN** the server returns 502 with an error message

### Requirement: Package metadata lookups SHALL be cached, bounded and logged

The endpoint and the server's existing npm package-metadata lookup SHALL share one cache with a 5-minute TTL that holds successes and failures alike, answers a cached failure with the status it had when first seen, holds at most 500 packages (the oldest entry evicted first), and makes at most one npm request at a time per package. Every 502 the endpoint returns SHALL write one line to the server log naming the package and the reason; a 404 SHALL NOT be logged. The existing lookup keeps its current logging.

#### Scenario: Cache hit
- **WHEN** the same package's metadata was fetched less than 5 minutes ago
- **THEN** the server answers from cache without querying npm

#### Scenario: Offline does not hammer npm
- **GIVEN** the npm registry cannot be reached and a lookup for `pi-flows` failed 1 minute ago
- **WHEN** the recommended-extensions list or the details form asks for `pi-flows` again
- **THEN** no new request is made to npm and the answer is the cached failure

#### Scenario: Outage is logged
- **GIVEN** the npm registry cannot be reached
- **WHEN** the endpoint answers 502 for `pi-flows`, from a fresh call or from cache
- **THEN** the server log has one line naming `pi-flows` and the reason

#### Scenario: Many distinct names
- **WHEN** 600 distinct valid package names are requested
- **THEN** the cache holds at most 500 of them
