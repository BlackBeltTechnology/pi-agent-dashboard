/**
 * Fixtures shared by `format-validators.test.ts` and `format-validators.budget.test.ts`.
 * See change: migrate-budget-assertions (B-craftweb-01).
 */

/** Latin-1 string → bytes. */
export const bytes = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, "latin1"));

/** The 16 MiB worst-case SVG document (deeply nested entity-bearing groups, repeated up to the size cap). */
export function worstCaseSvg(): Uint8Array {
  const unit = '<g a="1" b="2" c="&amp;x;" d="3" e="4">';
  const close = "</g>";
  const depth = 2000;
  const body = unit.repeat(depth) + close.repeat(depth);
  let doc = '<svg xmlns="http://www.w3.org/2000/svg">';
  const target = 16 * 1024 * 1024 - 64;
  while (doc.length + body.length < target) doc += body;
  doc += "</svg>";
  return bytes(doc);
}
