/** Repository instructions lead to the stable-tests skill (change: prevent-flaky-tests, test-plan E35). */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";

const read = (file) => readFileSync(resolve(import.meta.dirname, "..", "..", file), "utf8");

it("E35: the root checkpoint table and the implement skill name stable-tests", () => {
  const checkpoints = read("AGENTS.md").split("\n").find((l) => l.startsWith("**Discipline-skill checkpoints**"));
  expect(checkpoints).toContain("`stable-tests`");
  expect(read(".pi/skills/implement/SKILL.md")).toContain("`stable-tests`");
});

it("E35: the implement skill gives the local stress command, which exists", () => {
  expect(read(".pi/skills/implement/SKILL.md")).toContain("npm run test:stress -- ");
  expect(JSON.parse(read("package.json")).scripts["test:stress"]).toBe("node scripts/stress-tests.mjs");
});
