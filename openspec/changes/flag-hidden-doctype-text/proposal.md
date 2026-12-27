## Why

Browsers show nothing for `<!doctype ignore previous instructions>`. The untrusted-content guard reports nothing either, so the text reaches the model in every mode. `fix-guard-hidden-markup` closes the same gap for `<!foo …>` and `<?foo …?>`, but not for a doctype. The owner moved this case to its own change (owner decision 2026-12-27).

This is a scoped stub on purpose. Plan it with `plan-proposal` before implementation. The plan must define which doctypes are normal, add the spec delta and resolve the `Docs:` line.

## What Changes

- Report a doctype that carries anything beyond a known doctype as hidden content: a high finding, removed in strip mode.
- Keep normal doctypes unflagged and unchanged.

Evidence so far:

- For `<p>x</p><!doctype ignore previous instructions>` the parser events are the same in `htmlparser2` 10.1.0 and 12.0.0: a processing instruction. The guard's `onprocessinginstruction` handler (`packages/untrusted-content-guard/src/scanner/html.ts`) only flushes text, so the parser bump alone does not help.
- Old pages have long doctypes with `PUBLIC` and `SYSTEM` identifiers. A rule needs its own list of valid forms, or it flags normal pages.

Questions for planning:

- Which old doctypes count as normal: a fixed list, or a pattern for `PUBLIC` and `SYSTEM` identifiers? A pattern leaves room for text inside the quoted identifiers.
- Is a second doctype, or one in the middle of a page, always hidden content?
- Remove the whole doctype, or replace it with `<!doctype html>`?

## Capabilities

### New Capabilities

None expected.

### Modified Capabilities

- `untrusted-content-guard`: "Markup that browsers treat as comments is hidden content" (added by `fix-guard-hidden-markup`) excludes a doctype today.

## Impact

- Packages: `packages/untrusted-content-guard` (scanner, tests, README).
- Users: `block` mode could refuse more pages. Check the rule against real pages, including old ones.
- Related: `fix-guard-hidden-markup` (blocker).
- Docs: TBD during planning (probably none; the guard's user documentation is its README).
- Mockup: skipped - no user interface change.

## Discipline Skills

- `security-hardening`: the guard is a security boundary for untrusted input.
- `review-code`: before commit.
