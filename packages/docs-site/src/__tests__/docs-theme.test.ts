import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const PKG = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const docsCss = readFileSync(join(PKG, "src", "styles", "docs-theme.css"), "utf8");
const clientCss = readFileSync(join(PKG, "..", "client", "src", "index.css"), "utf8");

/** Body of the first block whose selector list starts with `selector`. */
function block(css: string, selector: RegExp): string {
  const m = css.match(new RegExp(`${selector.source}[^{]*\\{([^}]*)\\}`));
  if (!m) throw new Error(`no block ${selector}`);
  return m[1];
}
const tokens = (body: string): Map<string, string> =>
  new Map([...body.matchAll(/(--[\w-]+)\s*:\s*(#[0-9a-fA-F]{3,8})/g)].map((m) => [m[1], m[2].toLowerCase()]));

describe("docs-theme.css (E21)", () => {
  for (const [label, docsSel, clientSel] of [
    ["dark", /:root,\s*::backdrop/, /\n:root\s*/],
    ["light", /:root\[data-theme='light'\]/, /\n\[data-theme="light"\]\s*/],
  ] as const) {
    it(`${label}: every mapped --sl-color-* equals its source client token`, () => {
      const source = tokens(block(clientCss, clientSel));
      const lines = [...block(docsCss, docsSel).matchAll(/(--sl-color-[\w-]+)\s*:\s*(#[0-9a-fA-F]+);\s*\/\*\s*(--[\w-]+)\s*\*\//g)];
      expect(lines.length).toBeGreaterThanOrEqual(9);
      for (const [, sl, value, src] of lines) {
        expect(source.get(src), `${sl} <- ${src}`).toBe(value.toLowerCase());
      }
    });
  }
});
