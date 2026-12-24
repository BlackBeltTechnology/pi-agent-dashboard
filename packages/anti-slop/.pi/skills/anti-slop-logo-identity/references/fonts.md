# Brand fonts

Two separate choices: the font whose outlines start the **wordmark**, and the
**brand font** for text. They need not match. Once drawn, the logo is artwork:
use the file, never retype it from the font.

## Shortlist

Start from about six candidates that fit the brief's adjectives, then take two
finalists. Reject a candidate that fails any of these:

| Check | How |
|---|---|
| Licence | Read the font's own licence file. It must allow the planned use: modified outlines for a logo, web embedding, documents. OFL is a safe default |
| Characters | Every language and script the brand uses or plans. Accented letters are often missing or badly drawn, so test the real ones |
| Weights | The weights you need really exist. Do not let software fake a bold |
| Italic | Three cases: a drawn italic, a slanted version in the font (often the `slnt` axis), or none. Slanted is enough for a quote or a foreign word. With none, use bold for emphasis, or slant it yourself and check round letters at large sizes |
| Figures | Tabular figures if the brand sets prices or tables |
| Lookalikes | `I l 1` and `O 0` side by side. If they blur, set codes and IDs in a monospaced font |

`logo.mjs word` stops with an error when a character is missing, so it doubles
as a coverage check. Open the SVG too, because it cannot judge a badly drawn
accent. Put every special letter of the brand's languages in the text:

```bash
$L word font.ttf "<special letters>Il1O0" -o coverage.svg
```

## Comparing candidates

This skill names no fonts on purpose: a ready-made list gives every brand the
same look. Search a font library by the needs in the table above, then describe
each candidate in one line on every axis:

| Axis | Question |
|---|---|
| Tone | What kind of organisation does it sound like to the people who decide? |
| Fit with the logo | Does it balance the logo or exaggerate it? A round logo with an equally round font can look childish |
| Long text | Is a full page calm to read, or does it work only in headings? |
| Width | How much space does it take in tables, buttons and narrow columns? |
| Familiarity | Is it so common, or so tied to another brand, that it identifies nobody? |

Tone is a designer's opinion, so label it as one. If the first font that comes
to mind would suit any company, justify it from the brief or replace it.

One family for everything is the default, plus a monospaced font for codes. Do
not pair two fonts that look alike. For a script the family does not cover, add
a companion family with matching weight and proportions.

## Blind trial

Font names bias people, so compare without them.

1. Take one real page of the brand's most frequent material, such as a letter
   or a product page, with headings, body text, a table and numbers.
2. Render it once per candidate. Only the font changes.
3. **Match the apparent size.** Fonts with a larger x-height look bigger at the
   same point size. Correct by eye or with the `xheight` that `logo.mjs word`
   prints: point size in documents, CSS `size-adjust` on the web.
4. Name the files A and B. Keep the font names out of the page, the file name
   and the document title.
5. Show them to people from the real audience, a few from each
   group that matters, all on paper or all on screen. Half see A first, half B.
   Do not say that the font is the question.
6. Take the page away after 20 seconds and ask: **"What kind of company sent
   this? Three words."** Compare the answer with the brief's adjectives. After
   the second page: "Which would you trust with an important job, and why?"
   Never ask which is prettier. The same people can read the logo aloud.
7. Record who was asked and the result. A handful of people
   reveals gross misunderstandings, not proof. Until the trial has run, call the font
   **provisional**.

## Setting the type

Define size and weight per element, for screen and for print: title, section
heading, subheading, lead, body, button. Starting points to adjust:

- Two or three weights are enough, for example 400, 600 and 700.
- Lines of 60-65 characters at most.
- An amount and its currency never break across lines.

## Files

- Web: `woff2`; a variable font is fine.
- Word and PDF: use static files for each weight, not the variable font. Word
  users must install them; send a PDF to anyone who has not.
- Ship the italic or slanted files too. If they are missing, the program
  distorts the upright font.
- Keep the licence file next to the fonts.
- Load the font from one place, so that it can be swapped with one change.
