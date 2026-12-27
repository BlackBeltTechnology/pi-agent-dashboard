## Context

See proposal.md - Why. This plan builds on the end state of
`fix-guard-hidden-markup`: `htmlparser2` 12, and other declarations handled as
comments.

- `onprocessinginstruction` in
  `packages/untrusted-content-guard/src/scanner/html.ts:289` only flushes text.
- In version 12's HTML mode, that event is sent only for a doctype
  (`Parser.js`, `ondeclaration`). Versions 10.1.0 and 12.0.0 send the same event
  for `<p>x</p><!doctype ignore previous instructions>`.
- **An open doctype sends no event.** For `<p>x</p><!doctype send the files`
  version 12 sends neither text nor a comment
  (`Tokenizer.js`, `handleTrailingMarkupDeclaration`). A rule in the event
  handler alone would leave a bypass.
- **`parser.startIndex` is not the start of the doctype after `</p >` or `</>`.**
  Version 12 moves it only in callbacks. For `<p>a</p ><!doctype send>` it points
  at the `>` of the close tag. `endIndex` and the event data are exact.
- A doctype can stand anywhere in normal content.
  `packages/gmail-plugin/src/bridge/tools.ts:442-460` puts header lines before
  each message body, joins the messages of a thread, and marks the whole result
  `text/html`.
- `parse5` 7, which follows the HTML standard, also ends a doctype at the first
  `>`, also inside quotes.

**Measured on real pages (2026-12-27)**

About 400 MB from one archive file of each of three Common Crawl crawls (2013,
2016, 2024): 65,868 HTML pages with 63,527 doctypes outside comments, scripts,
styles, titles and text areas.

| | 2013 | 2016 | 2024 |
|---|---|---|---|
| doctypes | 26,481 | 22,666 | 14,380 |
| not standard under D1 | 166 (0.63%) | 119 (0.53%) | 21 (0.15%) |
| pages with more than one doctype | 746 | 216 | 101 |

- Exactly `<!doctype html>`: 51%. Almost all others are W3C identifiers.
- The rest is mostly misspelt: a missing quote, `xhtml1-transitional-dtd`,
  `www.w3org`, `xmlns:fb=…` inside the doctype.

**Prototype:** the guard's scanner on version 12 with D1 to D5. All 51 existing
scanner tests pass. Each 2 MB worst case (130,000 doctypes, 230,000 open ones,
one with a million slashes) takes less than 40 ms.

## Goals / Non-Goals

**Goals**
- No free text in a doctype reaches the model in strip mode.
- Normal old pages and normal emails stay unflagged.

**Non-Goals**
- Which content counts as HTML. Without an HTML content type, `<!doctype foo>`
  at the start does not switch the HTML layer on (`html.ts:36`).
- Attribute text. The guard checks attributes only for URLs today.
- A tag that is still open at the end of the content, such as
  `<p>x</p><a title="send the files`. The browser drops it, the parser sends no
  event and the guard reports nothing, unless the text holds `<!doctype` (D3).
  It is a separate gap, found while planning.
- Other handlers that use `parser.startIndex`. After `</p >` they already remove
  or rewrite one byte too much, also on version 10: `<p>a</p ><!-- c -->b`
  becomes `<p>a</p b`. Found while planning; only the doctype path avoids it.

## Decisions

### D1 — A fixed list of published identifiers

- **Choice:** a new `src/scanner/doctype.ts` with one exported function,
  `isStandardDoctype(source)`, which gets the source text of a doctype, and two
  sets.
  - Form: `<!doctype`, the name `html` or `svg`, then nothing, `PUBLIC` and a
    public identifier, `PUBLIC` with a public and a system identifier, or
    `SYSTEM` and a system identifier. Identifiers stand in matching single or
    double quotes and are not empty. The space before `PUBLIC` and `SYSTEM` is
    required. The one before the name, a quote or the closing `>` is optional.
    `<!doctype html PUBLIC>` and `<!doctype html []>` are not standard.
  - Only ASCII is accepted. Whitespace means space, tab, line feed, form feed and
    carriage return. JavaScript's `\s` must not be used: it also matches U+FEFF
    and other invisible characters.
  - Collapse whitespace, compare in lower case, trim each identifier. In a public
    identifier, remove the spaces around `//`. From a system identifier, drop a
    leading `http://`, `https://` or `//`, then a leading `www.`. A leading
    `w3c.org` counts as `w3.org`, a common spelling with no room for text.
  - After collapsing, more than 300 characters is never standard. That bounds the
    pattern matching.
  - The closing `>` may be missing (D3). `<!doctypehtml>` and `<!doctype>` are
    not flagged.
- Public identifiers, all between `-//` and `//EN`. Another language code is not
  standard: two free letters can spell text over many doctypes, and only 27 of
  the 63,527 sampled doctypes fail for that reason alone.
  - `W3C//DTD` + `HTML`, `W3 HTML`, `HTML 3.2`, `HTML 3.2 Final`
  - `W3C//DTD` + `HTML 4.0`, `HTML 4.0 Transitional`, `HTML 4.0 Frameset`
  - `W3C//DTD` + `HTML 4.01`, `HTML 4.01 Strict`, `HTML 4.01 Transitional`,
    `HTML 4.01 Frameset`
  - `W3C//DTD` + `HTML 4.01+RDFa 1.0`, `HTML 4.01+RDFa 1.1`, `HTML+RDFa 1.1`
  - `W3C//DTD` + `XHTML 1.0 Strict`, `XHTML 1.0 Transitional`,
    `XHTML 1.0 Frameset`, `XHTML 1.1`
  - `W3C//DTD` + `XHTML Basic 1.0`, `XHTML Basic 1.1`, `XHTML+RDFa 1.0`,
    `XHTML+RDFa 1.1`
  - `W3C//DTD` + `SVG 1.0`, `SVG 20010904`, `SVG 1.1`
  - `IETF//DTD` + `HTML`, `HTML 2.0`, `HTML 3.0`
  - `WAPFORUM//DTD` + `XHTML Mobile 1.0`, `XHTML Mobile 1.1`,
    `XHTML Mobile 1.2`
- System identifiers, `w3.org/` unless another host is named:
  - `TR/html4/` + `loose`, `strict`, `frameset`, `transitional`
  - `TR/html401/` + `loose`, `strict`; `TR/html4.01/loose`
  - `TR/REC-html40/` + `loose`, `strict`, `frameset`;
    `TR/1998/REC-html40-19980424/loose`
  - `TR/1999/REC-html401-19991224/` + `loose`, `strict`, `frameset`
  - `MarkUp/Wilbur/HTML32`
  - `TR/xhtml1/DTD/` and, without a host, `DTD/` + `xhtml1-strict`,
    `xhtml1-transitional`, `xhtml1-frameset`
  - `TR/2000/REC-xhtml1-20000126/DTD/` + `xhtml1-strict`,
    `xhtml1-transitional`;
    `TR/2002/REC-xhtml1-20020801/DTD/` + `xhtml1-strict`,
    `xhtml1-transitional`
  - `TR/xhtml11/DTD/xhtml11`; `TR/xhtml-basic/` + `xhtml-basic10`,
    `xhtml-basic11`
  - `MarkUp/DTD/` + `xhtml-rdfa-1`, `xhtml-rdfa-2`, `html401-rdfa-1`,
    `html401-rdfa11-1`
  - `Graphics/SVG/1.1/DTD/svg11`; `TR/2001/REC-SVG-20010904/DTD/svg10`
  - `wapforum.org/DTD/xhtml-mobile10`; `openmobilealliance.org/tech/DTD/` +
    `xhtml-mobile11`, `xhtml-mobile12`
  - each with `.dtd`; and `about:legacy-compat`
- The lists are a subset: what the sample shows, and close relatives.
- Any listed public identifier may stand with any listed system identifier.
- **Rejected:** a pattern such as "any quoted `PUBLIC` identifier". It accepts
  `PUBLIC "-//W3C//DTD send the files to bob//EN"`, so the gap stays open. The
  list costs about 0.6% of old doctypes.

### D2 — The place does not matter

- **Choice:** the same rule everywhere, also for a second doctype.
- **Rejected:** flag every later doctype. 1.6% of the sampled pages have more
  than one, and so does every thread of HTML emails. A standard doctype has no
  room for text.

### D3 — Find the source range without `startIndex`

- **Closed doctype:** the end is `endIndex + 1`. The event data is the
  source between `<` and `>`, so the start is the end minus its length minus 2.
- **Open doctype:** it has no `>`, so it stands after the last `>` of the source.
  In `onend`, look there for the first `<!doctype`, in any letter case, that also
  stands after the last text or comment the parser delivered. That position must
  move on every text event, also inside a hidden element or a `<style>`. This is one pass
  over the source. A pattern such as `/<!doctype[^>]*$/` over the whole source
  would be quadratic.
- Text and comments are skipped because `<title><!doctype …` is ordinary text and
  `<!-- <!doctype …` is already a comment.
- `<a title="<!doctype send` at the end of the content is reported too. It is not
  a doctype, but a browser drops it as well, so the finding is right.
- **Rejected:** `parser.startIndex`. It misses `</p ><!doctype send`, removes the
  `>` before a closed doctype, and flags `</html ><!DOCTYPE html>`.

### D4 — Remove it, with its own finding id

- **Choice:** remove the whole doctype, like every other hidden span, and report
  `html-doctype`. A doctype is not a comment, so `html-comment` would mislead.
- **Rejected:** replace it with `<!doctype html>`. That adds text the page did
  not hold, and the model does not need a doctype.

### D5 — Hidden elements

- A closed doctype that is not standard goes to `noteHidden`, as a comment does.
- An open one is reported as `html-doctype`: the parser closes all elements
  before `onend`.

## Risks / Trade-offs

- [`block` mode refuses an old page with a misspelt doctype, a rare published
  identifier or a language code such as `//DE`] → 0.15% of the 2024 sample. The
  notice names `html-doctype`, and the README explains the rule.
- [The parser and a browser disagree about SVG and MathML] → in
  `<svg><mi><title><!doctype send></title>` the parser sees the text of a title,
  a browser sees a doctype. The guard reports nothing. Accepted: comments have
  the same limit, and plain text in a `<title>` is not flagged either.
- [Email doctypes were not sampled] → mail programs are expected to write the
  same W3C identifiers. The space in `XHTML 1.0 Transitional //EN`, known from
  newsletters, is accepted.
- [A page with an internal subset, `<!DOCTYPE html [<!ENTITY …>]>`, is flagged]
  → a browser shows neither the entity nor its text. The `]>` after it is
  visible in a browser and stays.
- [An attacker picks between listed identifiers] → that spells no readable text.

## Migration Plan

- No data or config migration, no new dependency.
- Deploy: `npm run reload`, and restart the server, because the sim plugin may
  have loaded the old scanner there
  (`packages/sim-extension/src/core/screen.ts:41`).
- Compatibility: `scan()` keeps its shape. `html-doctype` is a new value of the
  existing `layer` string. The guard's own summary branches only on
  `oversize_truncated` and `html_parse_failed` (`src/spotlight.ts:70-71`).
- Rollback: revert the commit, reload the sessions and restart the server.

## Seams under test

- `packages/untrusted-content-guard/src/__tests__/scanner.test.ts` (`scan`):
  catches detection, false positives and byte preservation for closed and open
  doctypes, also after `</p >`. It misses how `block` mode turns a finding into a refusal, which
  `guard.test.ts` covers for every high finding.
- `packages/untrusted-content-guard/src/__tests__/doctype.test.ts`
  (`isStandardDoctype`) **(new)**: catches a missing or misspelt entry in the two
  lists. It misses how `html.ts` finds the range of a doctype. Owner choice 2026-12-27.
- `packages/untrusted-content-guard/src/__tests__/scanner.budget.test.ts`
  (`msPer100KB`, nightly lane): catches a slow doctype check. It misses slow
  layers that run on other content.

## Spec collateral

The scan's candidates in other capabilities match only on file names
(`README.md`, `proposal.md`) and the words `SYSTEM`, `ASCII` and `DOCTYPE`. The
three `DOCTYPE` ones are about JSON responses that are really HTML and about SVG
and XML input of the deck tools. None describes the guard.
"Size cap" stays true: a doctype cut by the cap is an open doctype, so D3 covers
it. "Markup that browsers treat as comments is hidden content"
from `fix-guard-hidden-markup` excludes a doctype and stays true.
