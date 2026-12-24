---
name: anti-slop-logo-identity
description: "Design a logo and brand identity from brief to final files, with measured legibility: one-line ideas, three black sketches from real font outlines, blind reading test, similarity search, decision point, then colour, fonts and brand guide. Triggers: \"design a logo\", \"wordmark\", \"logo critique\", \"rebrand\", \"brand identity\", \"brand guide\", \"choose a brand font\", \"favicon from the logo\"."
license: MIT
metadata:
  author: blackbelt-technology
  version: "0.1"
  sources: "Original text and code; ideas credited in packages/anti-slop/UPSTREAM.md."
---

# anti-slop-logo-identity

A logo identifies, it does not explain. It is one idea that works in a single
colour, at 16 px and in negative, and **people read the name correctly at first
sight**. The scripts measure what is wrong. What is good is the client's
decision. Answer in the user's language.

**Authority: advisory.** Findings feed the frontend-mockup-loop FIX step and
never override a WCAG-AA or severity gate.

## When to Use

A new logo, developing an existing one, a logo critique, choosing brand fonts,
or an identity and brand guide around a finished logo.

- Quick generated brand board for a new site: `anti-slop-brandkit`.
- Fonts only: read [references/fonts.md](references/fonts.md).
- Identity around a finished logo: start at step 8 and read
  [references/brand-guide.md](references/brand-guide.md).
- Icons for a product family: the section of that name in the same file.

## Setup

`<skill-dir>` is the directory of this file.

```bash
S="<skill-dir>/scripts"
L="node $S/logo.mjs"   # zsh: use ${=L}, or type the command out
```

The commands below come from `scripts/logo.mjs`, which needs Node 20 or newer.
`sheet`, `blind` and `overlap` also need Chrome or Chromium.

## Procedure

### 1. Brief

Ask in one message, five questions at most, and skip what the material already
answers. Needed: exact name, activity, audience; the ONE impression; 3-5
adjectives plus 2 it must never be; 3-5 competitors; where the logo lives most;
who decides. If the user wants results at once, write down your assumptions
and continue.

### 2. Landscape

Describe each competitor's logo in one line. Name three clichés of the sector:
the symbols, shapes and colours its logos already share. Reflex test: "Would I
suggest this to another company too?" If yes, justify it from the brief or
replace it.

### 3. Ideas

Write 8-12 one-sentence ideas, without drawing, across several logo types
(wordmark, lettermark, pictorial, abstract). If the sentence is also true of a
competitor, it is not an idea. Pick three that really differ from each other.

### 4. Sketch, in black

Wordmark: always start from the outlines of a real, freely usable (OFL) font
and add exactly **one** detail of your own. Never draw letters from scratch.
See [references/fonts.md](references/fonts.md) for choosing the font.

```bash
$L word font.ttf "name" --wght 600 -o wordmark.svg
```

If the name has two parts, one strong difference between them is enough: a
box, a colour or a second font, not all three. Two fonts that are nearly alike
look like a mistake.

Always make a **control** too: the name in the font, unchanged. Symbol: simple
shapes, calculated coordinates, real holes.

### 5. Test

For every sketch, before showing it:

```bash
$L sheet control.svg a.svg b.svg c.svg -o sheet.png     # open it and look
$L blind control.svg a.svg b.svg c.svg -d /tmp/blind    # anonymous images, key outside the folder
swift "$S/blind_read.swift" /tmp/blind/*.png            # macOS only
$L audit a.svg b.svg c.svg
```

- **Gate:** if the machine reads something other than the name, the variant
  cannot go forward as recommended. Fix it, or show it together with the fault.
- Machine reading only screens out. Acceptance takes 5-8 people who do not know
  the name ("Which letters do you see?").
- Without macOS, skip `scripts/blind_read.swift`, report machine reading as
  **not assessed** and rely on the human readers.
- Fix one named fault per variant per round, two rounds at most.
- Accents can be misread by the machine even in the control. Compare each
  variant with the control, not only with the name.
- Look at it rotated 180°, small and mirrored for unintended meanings.

### 6. Similarity

Search the black symbol and the full logo separately: Google Lens, Pinterest,
WIPO Global Brand Database, EUIPO TMview. For each tool record *run / not run*
and what it found. Search every short form separately, such as initials for the
icon: they collide more often than the full name. If a search did not run,
distinctiveness is **not assessed**. Never claim legal clearance.

### 7. Decision point: stop here

One sheet, black, equal size. For each variant: the idea in one sentence, why
it fits, its honest risk, its test results. Recommend one and wait for the
answer. Colour, mockups and the file package come only after the decision.

### 8. Build out

Work in this order:

1. Silhouette, then consistent angles and weights, then optical correction.
2. A separate small-size drawing, then the negative version.
3. Colour: at most 3, different from the competitors, contrast ≥ 3:1. Derive
   each candidate from what the company does, say what it means and name its
   weak point. Prefer one shade that works on light and dark.
4. Company icon: reuse the logo's own shapes at the same proportions. It must
   stay visible on light and dark, for example in a browser tab. Do not set it
   right beside the logo if the two repeat each other.
5. Brand font: [references/fonts.md](references/fonts.md).
6. Layouts and files, with strokes converted to outlines.
7. Brand guide: [references/brand-guide.md](references/brand-guide.md).

## Critique mode

Three separate verdicts, never averaged, each *pass / weak / fail / not
assessed*:

- **Simple:** the same drawing at every size.
- **Appropriate:** fits the adjectives in the brief.
- **Distinctive:** among the competitors and in the similarity search.

If any one fails, the logo fails.

## Pitfalls

- Many variations on a weak base: dozens can be made before anyone notices
  that a letter is misread. Test first, vary later.
- Letters can turn into an unplanned figure or face. Ask someone outside the
  project what they see.
- Rounding or slanting a letter needs a reason in its neighbours. Otherwise it
  reads as decoration or as a drawing error.
- Early colour draws attention away from the form.
- An agent started in the project folder is a poor blind reader: it learns the
  name from the project files.
- OCR can report confidence 1.00 on a wrong reading. Look at the letters, not
  the number.
- `audit` finds file faults only. It says nothing about the logo's quality.

## Verification

- A control was tested alongside the variants, and misreadings are reported.
- Every similarity tool is listed as run or not run.
- The user chose a variant before any colour work started.
- `audit` exits 0 on the final files, with no stroke warnings.
