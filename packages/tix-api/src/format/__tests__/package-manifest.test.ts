import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const manifest = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8"));

it("pins yaml exactly and ships no regex engine (E149)", () => {
  expect(manifest.dependencies.yaml).toMatch(/^\d+\.\d+\.\d+$/);
  expect(Object.keys(manifest.dependencies).sort()).toEqual(["ajv", "ajv-formats", "yaml"]);
});
