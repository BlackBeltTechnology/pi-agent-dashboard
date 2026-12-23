import { expect, it } from "vitest";
import { keyRoles, stateRank } from "../index.js";
import { brief, check, config, type Json, rules, schema, setKey, tree } from "./helpers/fixture.js";

const TICKET = "tickets/T-1/ticket.md";

/** `ticket.json` with one key renamed in place. */
function renamed(from: string, to: string, formerly = [from]): Json {
  const s = schema("ticket");
  s.properties = Object.fromEntries(Object.entries(s.properties).map(([k, v]) => (k === from ? [to, { ...(v as object), formerly }] : [k, v])));
  s.required = s.required.map((k: string) => (k === from ? to : k));
  return s;
}
const roles = (key_roles: object, edit: (c: Json) => void = () => {}) =>
  config((c) => {
    c.key_roles = key_roles;
    edit(c);
  });

it("applies the priority rules to the renamed key (E364)", () => {
  const cfg = roles({ priority: "severity" });
  const files = tree({ config: cfg, schemas: { ticket: renamed("priority", "severity") }, tickets: { "T-1": { static: { priority: null, severity: "High" } } } });
  expect(check(files)).toEqual([]);
  const found = check(setKey(files, TICKET, "severity", "urgent"));
  expect(brief(found)).toEqual(["name-unknown T-1/ticket.md"]);
  expect(found[0].message).toContain("severity");
  expect(keyRoles(cfg)).toMatchObject({ priority: "severity", type: "type", labels: "labels", rank: "rank" });
  expect(stateRank(cfg, "todo")).toBe(1);
});

it("mirrors tags from the renamed key (E364)", () => {
  const files = tree({
    config: roles({ labels: "topics" }),
    schemas: { ticket: renamed("labels", "topics") },
    tickets: { "T-1": { static: { labels: null, topics: "[ui]" } } },
  });
  expect(files.get(TICKET)).toContain('tags: ["label:ui"]');
  expect(check(files)).toEqual([]);
  expect(brief(check(setKey(files, TICKET, "tags", "[]")))).toEqual(["derived-mismatch T-1/ticket.md"]);
});

it("lets a dropped role lapse (E365)", () => {
  const s = schema("ticket");
  delete s.properties.rank;
  s.required = s.required.filter((k: string) => k !== "rank");
  expect(check(tree({ schemas: { ticket: s }, tickets: { "T-1": { static: { rank: null } } } }))).toEqual([]);
});

it("fails loudly on an unconfirmed rename (E366)", () => {
  const first = check(tree({ schemas: { ticket: renamed("priority", "severity") } }));
  const unbound = first.find((d) => d.rule === "key-role-unbound");
  expect(unbound?.file).toBe("tickets/.schema/ticket.json");
  expect(unbound?.message).toMatch(/`priority`.*`severity`.*tix validate --fix --rename-key priority=severity.*revert/);
  expect(rules(first.filter((d) => d.file === TICKET))).toContain("name-former");
  const second = check(tree({ config: roles({ priority: "severity" }), schemas: { ticket: renamed("priority", "urgency", ["priority", "severity"]) } }));
  expect(second.find((d) => d.rule === "key-role-unbound")?.message).toMatch(/`priority`.*`severity`.*`urgency`/);
});

it("rejects a binding to nothing or of two roles to one key (E367)", () => {
  expect(brief(check(tree({ config: roles({ priority: "bogus" }) })))).toEqual(["key-role-invalid config.yaml"]);
  const topics = schema("ticket");
  topics.properties.topics = { type: "array", items: { type: "string" } };
  expect(brief(check(tree({ config: roles({ labels: "topics", components: "topics" }), schemas: { ticket: topics } })))).toEqual(["key-role-invalid config.yaml"]);
});

it("reports a search weight keyed by a former key (E367)", () => {
  const cfg = roles({ priority: "severity" }, (c) => (c.search_weights = [{ when: { priority: "high" }, factor: 0.5 }]));
  const files = tree({ config: cfg, schemas: { ticket: renamed("priority", "severity") }, tickets: { "T-1": { static: { priority: null, severity: "High" } } } });
  const found = check(files);
  expect(brief(found)).toEqual(["name-former config.yaml"]);
  expect(found[0].message).toContain("severity");
});
