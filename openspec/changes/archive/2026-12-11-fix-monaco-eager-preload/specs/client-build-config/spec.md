# Spec Delta

## ADDED Requirements

### Requirement: Lazy Monaco chunk is excluded from the initial page load graph
The production client build SHALL emit the `monaco` chunk (both JS and CSS) as standalone lazy assets and exclude them from `dist/index.html` preloads and from the transitive static-import closure of the cold-landing graph.

#### Scenario: Entry HTML does not preload Monaco assets and Monaco chunks remain emitted
- **WHEN** the production client bundle is built into `packages/client/dist/`
- **THEN** `packages/client/dist/index.html` SHALL NOT contain any `<link rel="modulepreload">` referencing `assets/monaco-*.js`
- **AND** `packages/client/dist/index.html` SHALL NOT contain any `<link rel="stylesheet">` referencing `assets/monaco-*.css`
- **AND** `packages/client/dist/assets/` SHALL still contain emitted `monaco-*.js` and `monaco-*.css` assets (positive backstop against folding Monaco into `index`)

#### Scenario: Cold-landing transitive static-import closure excludes Monaco
- **WHEN** the production client bundle is built into `packages/client/dist/`
- **THEN** neither the entry `assets/index-*.js` chunk nor any chunk transitively statically imported by the cold-landing graph (`index.html` entry + `modulepreload` chunks) SHALL contain a static `import` (named, default, namespace, or bare side-effect `import "./monaco-*.js"`) referencing `monaco-*.js`
- **AND** dynamic `import("./monaco-*.js")` edges from lazy boundaries SHALL remain intact

#### Scenario: Monaco still loads on demand when a text file or JSON editor opens
- **WHEN** a user opens a file handled by `MonacoBuffer`, switches a markdown tab to Edit (`MarkdownEditor`), or opens the raw JSON settings editor (`PiSettingsJsonEditor`)
- **THEN** the `monaco` JS and CSS chunks SHALL load dynamically and render the editor without error
