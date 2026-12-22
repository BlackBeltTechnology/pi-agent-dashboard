# packages/tix-api/src/format

Pure format core. No fs, no network; `schemas.ts` reads the package's own schemas once at import.

| File | Purpose |
|------|---------|
| `attachments.ts` | `attachments.md` table rows + LFS pointer. `parseAttachments`, `renderAttachments`, `parseLfsPointer`. See change: add-ticket-common-format. |
| `base.ts` | Comparison-base rules: `BaseCheck` (events, comments, attachments, folders), `Usage`, `checkConfigAgainstBase`. See change: add-ticket-common-format. |
| `binding.ts` | `.frontmatter.yaml` check. `kindOfPath` fixes kind by path; `matchGlob` linear, no regex. See change: add-ticket-common-format. |
| `comments.ts` | `comments.md` blocks. `parseComments`, `renderComments`, `compareDated`. See change: add-ticket-common-format. |
| `conditions.ts` | `evaluateCondition`, `searchWeight`. See change: add-ticket-common-format. |
| `config-check.ts` | `checkConfig`, `roleProblems`: names, references, themes, weights. See change: add-ticket-common-format. |
| `config.ts` | Lenient config view: `Names`, `configModel`, `keyRoles`, `stateRank`. See change: add-ticket-common-format. |
| `derive.ts` | Fold → derived keys and files. `derive`, `regenerate`, `readFolderState`, `deriveFolder`. Never reads a neighbour. See change: add-ticket-common-format. |
| `events.ts` | `parseEvents`, `orderEvents`, `fold`. Closed event shape in code. See change: add-ticket-common-format. |
| `frontmatter.ts` | kb-safe profile. Line parser `parseFrontmatter`, canonical `emitFrontmatter`. See change: add-ticket-common-format. |
| `helpers.ts` | Pinned `compare*`, `slug`, `sanitizeFileName`. See change: add-ticket-common-format. |
| `index.ts` | Package root exports. See change: add-ticket-common-format. |
| `rules.ts` | `RULES`, `Diagnostic`, `diag`. See change: add-ticket-common-format. |
| `schemas.ts` | Bundled registry `getSchema`; meta-schema + core-key check; `compileRepoSchema` = only compile path. See change: add-ticket-common-format. |
| `shapes.ts` | Regexes and predicates for keys, ids, instants, URLs, change paths. See change: add-ticket-common-format. |
| `source.ts` | `ReadAdapter`, `Source`: every read, `read-failed` once per path. Synchronous. See change: add-ticket-common-format. |
| `text.ts` | CRLF, frontmatter split, code fences, conflict markers, `demoteHeadings`. See change: add-ticket-common-format. |
| `themes.ts` | `matchThemes`: literal whole-word phrases, 65 536-unit window. See change: add-ticket-common-format. |
| `tree.ts` | `checkTree`: all validity rules. See change: add-ticket-common-format. |
| `validate.ts` | One frontmatter block vs its schema; `schemaView` falls back to core keys. See change: add-ticket-common-format. |
| `yaml-file.ts` | YAML 1.2 files into plain data; anchors, aliases, tags refused. See change: add-ticket-common-format. |
