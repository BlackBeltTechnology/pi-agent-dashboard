import { expect, it } from "vitest";
import { getSchema } from "../index.js";
import { KINDS } from "../schemas.js";
import { check, template } from "./helpers/fixture.js";

it("a freshly initialised tree is valid (E306)", () => {
  const files = new Map([
    ["tickets/AGENTS.md", template("tickets-guide.md")],
    ["tickets/config.yaml", template("config.yaml")],
    ["tickets/.frontmatter.yaml", template("frontmatter-binding.yaml")],
    ...KINDS.map((k) => [`tickets/.schema/${k}.json`, JSON.stringify(getSchema(k))] as [string, string]),
  ]);
  expect(check(files)).toEqual([]);
});
