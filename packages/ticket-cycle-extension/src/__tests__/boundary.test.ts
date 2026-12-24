/**
 * The package only wraps the API: no files, no git, no database, no kb of its own (test-plan E49).
 * @structural-pin what the package imports is a property of its source, which no call can show.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

const PACKAGE = fileURLToPath(new URL("../../", import.meta.url));

it("E49: the sources import only the API, pi, typebox, node:path and the text helper of node:util", () => {
  const sources = readdirSync(join(PACKAGE, "src")).filter((name) => name.endsWith(".ts"));
  expect(sources).toContain("index.ts");
  const imported = sources.flatMap((name) => [...readFileSync(join(PACKAGE, "src", name), "utf8").matchAll(/(?:\bfrom|\bimport|\brequire)\s*\(?\s*["']([^"']+)["']/g)].map((m) => m[1]));
  const outside = [...new Set(imported)].filter((specifier) => !specifier.startsWith("./")).sort();
  expect(outside).toEqual(["@blackbelt-technology/tix-api/api", "@earendil-works/pi-coding-agent", "node:path", "node:util", "typebox", "typebox/value"]);
});

it("E49: tix-api is the only dependency", () => {
  const manifest = JSON.parse(readFileSync(join(PACKAGE, "package.json"), "utf8"));
  expect(Object.keys(manifest.dependencies)).toEqual(["@blackbelt-technology/tix-api"]);
});
