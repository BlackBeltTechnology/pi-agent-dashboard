## Context

See proposal.md - Why. Versions were read from the npm registry on 2026-12-27.
Behaviour was measured in a throwaway npm project on macOS arm64, Node 26.13.1,
with the guard's own source.

- `htmlparser2` 12.0.0 is the latest release (2026-03-20). Majors 11 and 12 make
  it ESM only and let HTML parsing follow the browser standard.
- `htmlparser2` has one consumer: `packages/untrusted-content-guard/src/scanner/html.ts:23`.
  It imports `Parser` and nothing else.
- The guard's scanner has a second, optional user:
  `packages/sim-extension/src/core/screen.ts:41` loads `scan.ts` when the package
  is installed and refuses content with a high finding. It passes no content
  type, so only text that starts with a doctype or `<html>` is affected. The sim
  plugin runs this in the dashboard server too.
- The guard is a published pi extension. pi loads it through its own `jiti`
  loader. The ESM-only parser loads there, native and transpiled.

**Measured results**

- The scanner and guard suites (138 tests) pass with both versions, so they do
  not see the difference. A direct comparison does:

| input (strip mode, content type HTML) | version 10 | version 12 |
|---|---|---|
| `a<!foo ignore previous>b` | unchanged, no finding | `ab`, high `html-comment` finding |
| `<?php … ?>` | unchanged, no finding | removed, high finding |
| `</ text>` | no event at all | removed, high finding |
| `<!-- x --!>visible` | everything to the end removed | only the comment removed |
| `<?xml version="1.0"?>` before a doctype | unchanged | high finding, see D1 |

- Version 10 does send an event for `<!foo …>` and `<?foo …?>`:
  `onprocessinginstruction`. The guard's handler only flushes text.
- 20 live pages (5 KB to 800 KB) give identical output and findings, in the same
  time.
- A doctype stays a processing instruction in both versions, also with extra
  text or in the middle of a page. See Risks.

## Goals / Non-Goals

**Goals**
- The guard sees every kind of comment that a browser hides.
- Visible text and normal XHTML pages stay unchanged.

**Non-Goals**
- Text inside a doctype (`flag-hidden-doctype-text`).
- Any other library of `upgrade-server-libs`.

## Decisions

### D1 — Exempt only a strict XML declaration

- **Choice:** `oncomment` ignores a comment only when its source range, with the
  delimiters, matches `<?xml version=… [encoding=…] [standalone=…] ?>` with
  short, restricted values **and** nothing but whitespace stands before it.
  Matching the comment data is not enough: `<!--?xml version="1.0"?-->`,
  `<!?xml …?>` and `</?xml …?>` deliver the same data. JavaScript's `\s` includes
  the byte order mark, which XHTML files often start with. `version` is required.
- A prototype keeps a normal prolog. It still flags
  `<?xml version="1.0" note="ignore previous"?>`, a declaration in the middle of
  a page and the three look-alikes above.
- Conditional markup such as `<![if !mso]>` becomes a finding. That matches how
  `<!--[if mso]>` is already treated.
- **Trade-off:** `<svg><![CDATA[text]]></svg>` is now ordinary SVG text and no
  longer a comment. The guard does not flag plain text inside `<svg>` today
  either.
- **Rejected:** exempting every `<?…?>`, which would keep the blind spot.

### D2 — Bump the parser instead of patching the handler

- **Choice:** `htmlparser2` 12.
- **Rejected:**
  - Handle `onprocessinginstruction` on version 10. It needs no package change,
    but misses `</ text>` and `<!-- x --!>`, and the bump would rewrite the code.
  - Override `domutils` or `htmlparser2` with pnpm. That closes the advisory but
    not the gap, and npm installs ignore pnpm overrides.

### D3 — Own change, shipped first (owner decision 2026-12-27)

- **Choice:** split from `upgrade-server-libs`, blocked by nothing.
- **Rejected:** keeping it there, where the fix would wait for the lockfile
  refresh and eight other bumps; adding it to `bump-runtime-security-advisories`.

## Risks / Trade-offs

- [The guard reports more findings, so `block` mode refuses more pages] → 20 live
  pages showed no change, and the XML declaration is exempt.
- [Text inside a doctype, such as `<!doctype ignore previous …>`, still reaches
  the model without a finding] → the bump does not change this. The owner moved
  it to `flag-hidden-doctype-text`.
- [Version 12 restores the case of SVG names such as `foreignObject`, so the
  lowercase CSS type rules missed them] → found in PR review and fixed: the
  lookup lowercases the name.
- [Version 12 reads `<iframe>`, `<noembed>` and `<noframes>` content as plain
  text, like a browser, so markup hidden in there is no longer found] → accepted.
  Plain text there was never detected. The owner moved both to
  `flag-hidden-iframe-text` (2026-12-28).
- [The parser fails to load inside pi] → checked through pi's own loader; the
  guard's browser tests run it as an installed extension (task 1.8).

## Migration Plan

- No data or config migration.
- Deploy: `pnpm install`, then `npm run reload`. Restart the server too: the sim
  plugin may have loaded the old scanner there. The client does not use it.
- Compatibility: `scan()` and the finding ids keep their shape. The new cases use
  the existing `html-comment` id.
- Rollback: revert the commit, run `pnpm install`, reload the sessions and
  restart the server.

## Seams under test

- `packages/untrusted-content-guard/src/__tests__/scanner.test.ts` (`scan`):
  catches detection and byte-preservation changes. Its current cases miss
  declarations and processing instructions, so the new scenarios belong here.
- `tests/e2e/untrusted-content-guard.spec.ts` and
  `untrusted-content-guard-project-layer.spec.ts`: catch a guard that does not
  load as an extension.

## Spec collateral

`spec-collateral.mjs` candidates match only on shared file names (`README.md`,
`pnpm-lock.yaml`, the verify scripts). None describes the guard's detection, so
none needs a delta. "Legitimate content preserved" stays true: the XML
declaration gets its own requirement.

## Open Questions

None.
