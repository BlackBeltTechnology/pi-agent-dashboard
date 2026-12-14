## ADDED Requirements

### Requirement: Hashed assets are cacheable and missing assets are real 404s
The server SHALL serve files under `/assets/` with `Cache-Control: public, max-age=31536000, immutable`. A request for a non-existent `/assets/*` path SHALL return HTTP 404 (`Cache-Control: no-store`) and MUST NOT fall back to the SPA `index.html`, in production and in the dev not-found fallback.

#### Scenario: Existing hashed asset
- **WHEN** a client requests an existing `/assets/<name>-<hash>.js`
- **THEN** the response SHALL carry the immutable long-cache header

#### Scenario: Chunk from a previous build
- **WHEN** a client requests `/assets/<old-hash>.js` that no longer exists
- **THEN** the response SHALL be 404 and not HTML
