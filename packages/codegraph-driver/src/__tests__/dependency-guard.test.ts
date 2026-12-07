/**
 * kb-independence guard (test-plan E18, task 2.6): the code plane must never import the docs plane.
 * Applied to ALL THREE codegraph packages; the driver is additionally free of pi (`@earendil-works/*`).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const packagesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const KB_IMPORT = /["']@blackbelt-technology\/pi-dashboard-kb(-extension|-plugin)?(\/[^"']*)?["']/;
const PI_IMPORT = /["']@earendil-works\/[^"']*["']/;

function* sources(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "__tests__") continue;
    const p = path.join(dir, name);
    if (statSync(p).isDirectory()) yield* sources(p);
    else if (/\.(ts|tsx|mjs|js)$/.test(name)) yield p;
  }
}

/** The pure scan the tests below use; exported shape lets the guard be proven to bite. */
export function offenders(files: Iterable<{ file: string; text: string }>, pattern: RegExp): string[] {
  const out: string[] = [];
  for (const { file, text } of files) if (pattern.test(text)) out.push(file);
  return out;
}

function load(pkg: string) {
  const root = path.join(packagesDir, pkg, "src");
  try {
    return [...sources(root)].map((file) => ({ file, text: readFileSync(file, "utf8") }));
  } catch {
    return []; // package not created yet
  }
}

describe("codegraph dependency guard", () => {
  it.each(["codegraph-driver", "codegraph-extension", "codegraph-plugin"])("%s imports nothing from the kb packages", (pkg) => {
    expect(offenders(load(pkg), KB_IMPORT)).toEqual([]);
  });
  it("the driver imports nothing from pi", () => {
    expect(offenders(load("codegraph-driver"), PI_IMPORT)).toEqual([]);
  });
  it("the guard actually bites (a kb import is detected, a pi import is detected)", () => {
    expect(offenders([{ file: "x.ts", text: 'import { a } from "@blackbelt-technology/pi-dashboard-kb";' }], KB_IMPORT)).toEqual(["x.ts"]);
    expect(offenders([{ file: "y.ts", text: 'import x from "@blackbelt-technology/pi-dashboard-kb-extension/sub";' }], KB_IMPORT)).toEqual(["y.ts"]);
    expect(offenders([{ file: "z.ts", text: 'import x from "@earendil-works/pi-coding-agent";' }], PI_IMPORT)).toEqual(["z.ts"]);
  });
});
