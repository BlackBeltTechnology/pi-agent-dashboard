# Brand guide

Write it only after the logo is chosen. It should let someone who never met the
designer make a correct page. Mark every rule as **[D]** decided (by whom) or
**[P]** proposed, and end with the list of open decisions. Never present a
proposal as a decision.

## Contents

1. **Principles.** Four to six sentences for the person who reads nothing else.
2. **The brand.** What the company does, then its adjectives as a table:
   *adjective / looks like / does not look like*. Add the "never" list and the
   sector clichés to avoid.
3. **Logo.** Colour, single-colour and negative versions, and which background
   each is for. Clear space measured by a part of the logo. Minimum size on
   screen and in print, and what replaces the logo below it. Show wrong uses.
4. **Company icon.** For the browser tab, profile picture and app icon, with
   its own 16 px drawing. State how the name is written in text.
5. **Colours.** A table by role, not by name: brand, brand as text, text, muted
   text, background, surface, line. Give light and dark values.
6. **Fonts.** The scale and rules from [fonts.md](fonts.md).
7. **Icons.** One pictogram set, never mixed. Rules for product icons, if any.
8. **Layout and motion.** Corners, spacing, content width, buttons.
   Motion shows order, and respects reduced-motion settings.
9. **Voice.** Form of address and exact product names, plus a table of
   *write this / not this* with real sentences.
10. **Materials.** For each thing the brand really produces, such as a website,
    documents, slides or packaging: what is required and what to watch for.
11. **Files.** Where each final file and each source lives.

## Colour rules

- Text contrast is at least 4.5:1 in every theme. The brand colour often fails
  as small text, so give it a separate text shade.
- Say how much of each colour to use. An accent that is everywhere no longer
  marks anything.
- Colour alone never carries meaning. An error also says what is wrong.

## Product icon family

- Write one sentence on what the product does. Take the object from that, not
  from the name. Keep a motif that customers already recognise.
- Decide what the family shares, such as the grid, corners, stroke or fill, and
  one element taken from the logo. Everything else should differ. Reusing the
  same source shapes keeps the shared parts identical.
- Draw at least three variants with different silhouettes, in black.
- Measure the silhouettes pairwise. Leave out the shared parts, such as a
  background tile, or everything looks alike:

  ```bash
  $L overlap product-a.svg product-b.svg product-c.svg
  ```

  Redraw a pair above 65%. The limit is a rule of thumb, so look at the
  pairs too.
- Put the whole family on one sheet with the product names beside the icons.
- Check at 32 and 16 px. If it blurs at 16, make a simpler drawing.
- Ask someone who does not know it what they see.

## Claims and other people's marks

- Label sample data as sample data. An estimate is not a result.
- Use a client reference only with permission.
- For a measured number, state what was measured and when.
- Check the owner's trademark policy before using a third-party logo, and never
  imply a partnership that does not exist.

## Before release

- The logo is the final file, with clear space, at or above minimum size.
- Colours are used in the proportions the guide sets.
- Contrast passes in every theme.
- No cliché imagery and no pictograms from another set.
- Names are exact, samples are labelled and numbers can be backed up.
- Checked on a phone and, where relevant, on paper.
