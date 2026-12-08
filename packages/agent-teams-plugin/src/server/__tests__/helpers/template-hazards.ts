/**
 * YAML-hazard fixtures (test-plan S10) shared by the blocking `templates.test.ts` and its budget copy
 * `templates.budget.test.ts`.
 * See change: migrate-budget-assertions (B-teams-17).
 */

export const fm = (yaml: string, body = "b") => `---\n${yaml}\n---\n${body}\n`;
export const hazards: Array<[string, string]> = [
  ["anchor and alias", fm("name: t\nx: &a 1\ny: *a")],
  ["anchor only", fm("name: t\nx: &a 1")],
  ["merge key", fm("name: t\nbase: {a: 1}\nm:\n  <<: {a: 2}")],
  ["custom tag", fm("name: t\nx: !!js/function foo")],
  ["!!binary", fm("name: t\nx: !!binary aGVsbG8=")],
  ["duplicate keys", fm("name: t\nname: t")],
  ["scalar frontmatter", fm("just a scalar")],
  ["sequence frontmatter", fm("- a\n- b")],
  ["missing closing fence", "---\nname: t\nbody never closed\n"],
  ["missing opening fence", "name: t\n---\nbody\n"],
  ["empty frontmatter", fm("")],
  ["10000-deep nesting", fm(`name: t\nx: ${"[".repeat(10000)}${"]".repeat(10000)}`)],
  ["10000-deep mapping", fm(`name: t\nx: ${"{a: ".repeat(10000)}1${"}".repeat(10000)}`)],
  ["billion laughs", fm(`name: t\na: &a ${JSON.stringify(Array(20).fill("lol"))}\n${Array.from({ length: 9 }, (_, i) => `b${i}: &b${i} [${Array(20).fill(i === 0 ? "*a" : `*b${i - 1}`).join(",")}]`).join("\n")}`)],
];
