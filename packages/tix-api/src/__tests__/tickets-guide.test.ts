// The guide's routing row and the guideline of the `ticket_handling` tool say the same (add-ticket-handling-tool, test-plan E32).
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

it("E32: the guide routes ticket questions to ticket_handling / ticket_search before kb_search", () => {
  const guide = readFileSync(new URL("../../templates/tickets-guide.md", import.meta.url), "utf8");
  const row = guide.split("\n").find((line) => line.startsWith("|") && line.includes("`ticket_handling`")) ?? "";
  expect(row).toContain("`ticket_search`");
  expect(row).toMatch(/query is required/);
  expect(row).toMatch(/not `kb_search`/);
  expect(row).toMatch(/For ticket questions this row wins over any general "kb_search first" rule/);
});
