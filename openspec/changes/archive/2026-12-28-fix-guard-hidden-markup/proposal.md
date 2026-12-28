## Why

The untrusted-content guard removes text that a page hides from people but not
from the model. It misses one kind of hidden text today.

- **Hidden text reaches the model.** Browsers turn `<!foo …>` and `<?foo …?>` in
  HTML into invisible comments. `htmlparser2` 10 reports them as processing
  instructions, which the guard ignores. The text reaches the model without a
  finding, in every mode. Version 12 reports them as comments, and the guard
  then removes them. Reproduced with the guard's own code (design, Context).
- **Too much is removed after `--!>`.** A browser ends a comment at `--!>`.
  Version 10 does not, so the guard removes everything after it, up to the end
  of the document.
- **The bump also closes the `domutils` advisories in the guard**
  (GHSA-67qx-9g9r-35qr and GHSA-42h4-gpjh-8xhf, high). They are not urgent: the
  guard uses only the `Parser` class, so it never calls an affected function.

This was the first part of `upgrade-server-libs`. It ships on its own and first,
because the gap is open today and the fix needs no other change (owner decision
2026-12-27).

## What Changes

- `packages/untrusted-content-guard`: `htmlparser2` `^10.1.0` → `^12.0.0`, which
  brings `domutils` 4.1.0.
- Declarations such as `<!foo …>`, processing instructions such as `<?php … ?>`,
  and `</ text>` count as comments: a high finding, removed in strip mode.
- A comment closed by `--!>` ends there. The visible text after it stays.
- A well-formed XML declaration at the start of a page is not treated as a
  hidden comment, so XHTML pages stay unchanged.

Not changed:

- Text inside a doctype (`<!doctype ignore previous …>`) still passes unseen.
  That needs its own rule: `flag-hidden-doctype-text`.
- `mailparser` was the other runtime user of `domutils` 3.x.
  `bump-runtime-security-advisories` moves it to 3.15.14, which bundles the
  fixed code.
- `domutils` 3.x stays in the docs-site build tree (`astro` > `svgo` >
  `css-select` 6). It is build-only and never ships to users.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `untrusted-content-guard`: two added requirements. Markup that browsers turn
  into comments counts as hidden content, and an XML declaration at the start
  of a page is preserved.

## Impact

- Files:
  - `packages/untrusted-content-guard/package.json`, `README.md` and
    `src/scanner/html.ts`
  - `packages/untrusted-content-guard/src/__tests__/scanner.test.ts`
  - `tests/e2e/untrusted-content-guard.spec.ts`: selector only. The guard's
    prompt has offered "Allow once" instead of "Yes" since 296f7e3eb
  - `pnpm-lock.yaml` and the `AGENTS.md` rows of the touched files
- Users: `block` mode can refuse a page that passed before, if the page holds
  such markup. 20 live pages showed no difference.
- Platforms: plain JavaScript, no install script, no `allowBuilds` change.
  `htmlparser2` 12 needs Node 20.19 or later; the repo runs on 26.
- Licence: MIT, unchanged.
- Data: no migration. The guard stores nothing that depends on the parser.
- Rollback: revert the commit, run `pnpm install`, then `npm run reload` and
  restart the server.
- Docs: none - no page of the docs site describes what the guard detects, and no
  setting, command or control changes. The guard is an optional add-on; its user
  documentation is the package README, which is updated here (task 1.7).
- Mockup: skipped - no user interface change.

## Discipline Skills

- `security-hardening`: the guard is a security boundary for untrusted input.
- `review-code`: before commit.
