/**
 * Tests for the custom event groups config store
 * (`~/.pi/dashboard/custom-event-groups.json`).
 *
 * See change: add-custom-event-group-filters (tasks 1.1–1.5).
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  defaultCustomEventGroupPrefs,
  RESERVED_OTHER_GROUP_ID,
  SHIPPED_CUSTOM_EVENT_GROUPS,
} from "../custom-event-groups.js";
import { CustomEventGroupsStore } from "../custom-event-groups-store.js";

let tmpDir: string;

beforeEach(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "ceg-test-"));
});

afterEach(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function storePath(name = "custom-event-groups.json"): string {
  return path.join(tmpDir, name);
}

function readStoreFile(p: string): any {
  return JSON.parse(fs.readFileSync(p, "utf-8"));
}

describe("shipped defaults (task 1.1)", () => {
  it("cover the emitters listed in proposal.md", () => {
    const byId = new Map(SHIPPED_CUSTOM_EVENT_GROUPS.map((g) => [g.id, g]));
    // memory telemetry — default HIDDEN
    expect(byId.get("memory")).toMatchObject({ pattern: "^om\\.", default: false });
    // web search results — actual content, visible
    expect(byId.get("search")).toMatchObject({ pattern: "^web-search-results$", default: true });
    // Core names no plugin event type: those plugins declare their own groups.
    // See change: externalize-flows-and-subagents (D4).
    for (const id of ["subagents", "flows", "diagnostics"]) expect(byId.has(id)).toBe(false);
    // goal plugin entries, visible
    expect(byId.get("goals")).toMatchObject({ default: true });
  });

  it("default prefs seed every shipped group plus the reserved other", () => {
    const prefs = defaultCustomEventGroupPrefs();
    for (const g of SHIPPED_CUSTOM_EVENT_GROUPS) {
      expect(prefs[g.id]).toBe(g.default);
    }
    expect(prefs[RESERVED_OTHER_GROUP_ID]).toBe(true);
  });
});

describe("store: missing file (task 1.2)", () => {
  it("creates the file with shipped defaults and records every shipped id", () => {
    const p = storePath();
    const store = new CustomEventGroupsStore({ filePath: p });
    const groups = store.list();
    // other synthesized last
    expect(groups[groups.length - 1]?.id).toBe(RESERVED_OTHER_GROUP_ID);
    expect(groups.some((g) => g.id === "memory" && g.default === false)).toBe(true);

    const file = readStoreFile(p);
    expect(file.version).toBe(1);
    const fileIds = file.groups.map((g: any) => g.id);
    for (const g of SHIPPED_CUSTOM_EVENT_GROUPS) expect(fileIds).toContain(g.id);
    expect(fileIds).toContain(RESERVED_OTHER_GROUP_ID);
    for (const g of SHIPPED_CUSTOM_EVENT_GROUPS) {
      expect(file.seenShippedIds).toContain(g.id);
    }
  });
});

describe("store: malformed configuration fails open (task 1.3)", () => {
  it("unparseable JSON falls back to shipped defaults, warns, leaves the file untouched", () => {
    const p = storePath();
    fs.writeFileSync(p, "{ not json !!!");
    const warns: string[] = [];
    const store = new CustomEventGroupsStore({ filePath: p, warn: (m) => warns.push(m) });
    expect(store.list().some((g) => g.id === "memory")).toBe(true);
    expect(warns.length).toBeGreaterThan(0);
    // file NOT rewritten
    expect(fs.readFileSync(p, "utf-8")).toBe("{ not json !!!");
  });

  it("non-array groups falls back to shipped defaults", () => {
    const p = storePath();
    fs.writeFileSync(p, JSON.stringify({ version: 1, groups: "nope", seenShippedIds: [] }));
    const store = new CustomEventGroupsStore({ filePath: p });
    expect(store.list().some((g) => g.id === "memory")).toBe(true);
  });

  it("entry missing id is skipped, valid entries retained", () => {
    const p = storePath();
    fs.writeFileSync(
      p,
      JSON.stringify({
        version: 1,
        groups: [{ label: "no id", pattern: "^x$", default: true }, { id: "mine", label: "Mine", pattern: "^mine\\.", default: false }],
        seenShippedIds: [],
      }),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    const ids = store.list().map((g) => g.id);
    expect(ids).not.toContain(undefined);
    expect(ids).toContain("mine");
    expect(ids).toContain("memory"); // shipped merge still ran
  });

  it("duplicate id keeps the first entry and skips the later one", () => {
    const p = storePath();
    fs.writeFileSync(
      p,
      JSON.stringify({
        version: 1,
        groups: [
          { id: "dup", label: "First", pattern: "^first\\.", default: true },
          { id: "dup", label: "Second", pattern: "^second\\.", default: false },
        ],
        seenShippedIds: [],
      }),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    const dup = store.list().find((g) => g.id === "dup");
    expect(dup?.label).toBe("First");
    expect(store.list().filter((g) => g.id === "dup")).toHaveLength(1);
  });

  it("missing or uncompilable pattern skips only its own group", () => {
    const p = storePath();
    fs.writeFileSync(
      p,
      JSON.stringify({
        version: 1,
        groups: [
          { id: "bad1", label: "No pattern", default: true },
          { id: "bad2", label: "Bad regex", pattern: "([unclosed", default: true },
          { id: "good", label: "Good", pattern: "^good\\.", default: true },
        ],
        seenShippedIds: [],
      }),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    const ids = store.list().map((g) => g.id);
    expect(ids).not.toContain("bad1");
    expect(ids).not.toContain("bad2");
    expect(ids).toContain("good");
  });
});

describe("store: reserved other (task 1.4)", () => {
  it("synthesizes other when the file omits it", () => {
    const p = storePath();
    fs.writeFileSync(
      p,
      JSON.stringify({
        version: 1,
        groups: [{ id: "mine", label: "Mine", pattern: "^mine\\.", default: false }],
        seenShippedIds: [],
      }),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    const groups = store.list();
    expect(groups.some((g) => g.id === RESERVED_OTHER_GROUP_ID)).toBe(true);
    // last position — resolution fallback
    expect(groups[groups.length - 1]?.id).toBe(RESERVED_OTHER_GROUP_ID);
  });
});

describe("store: reserved other is always the last resort", () => {
  it("relocates a user-authored other that sits mid-file to the tail", () => {
    const p = storePath();
    fs.writeFileSync(
      p,
      JSON.stringify({
        version: 1,
        groups: [
          { id: "other", label: "User Other", pattern: "^x$", default: false },
          { id: "mine", label: "Mine", pattern: "^mine\\.", default: true },
        ],
        seenShippedIds: [],
      }),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    const groups = store.list();
    expect(groups[groups.length - 1]?.id).toBe(RESERVED_OTHER_GROUP_ID);
    // identity preserved — only the position moved
    const other = groups[groups.length - 1];
    expect(other.label).toBe("User Other");
    expect(other.default).toBe(false);
    expect(groups.some((g) => g.id === "mine")).toBe(true);
  });
});

describe("store: seenShippedIds upgrade-merge (task 1.5)", () => {
  function writeUserFile(p: string, groups: any[], seenShippedIds: string[]): void {
    fs.writeFileSync(p, JSON.stringify({ version: 1, groups, seenShippedIds }));
  }

  it("genuinely new shipped group is appended after user entries and recorded", () => {
    const p = storePath();
    // Simulate a file from before the `goals` group shipped.
    const shippedWithoutGoals = SHIPPED_CUSTOM_EVENT_GROUPS.filter((g) => g.id !== "goals");
    writeUserFile(
      p,
      [{ id: "userrule", label: "User", pattern: "^om\\.observations\\.", default: true }, ...shippedWithoutGoals],
      shippedWithoutGoals.map((g) => g.id),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    const ids = store.list().map((g) => g.id);
    // appended AFTER user-authored entries
    expect(ids.indexOf("goals")).toBeGreaterThan(ids.indexOf("userrule"));
    const file = readStoreFile(p);
    expect(file.seenShippedIds).toContain("goals");
  });

  it("deleted shipped group stays deleted across loads", () => {
    const p = storePath();
    const shippedWithoutMemory = SHIPPED_CUSTOM_EVENT_GROUPS.filter((g) => g.id !== "memory");
    // User deleted `memory`; seenShippedIds still lists it.
    writeUserFile(
      p,
      [...shippedWithoutMemory],
      SHIPPED_CUSTOM_EVENT_GROUPS.map((g) => g.id),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    expect(store.list().some((g) => g.id === "memory")).toBe(false);
    // second load — still not resurrected
    const store2 = new CustomEventGroupsStore({ filePath: p });
    expect(store2.list().some((g) => g.id === "memory")).toBe(false);
  });

  it("merged group is appended after a broader user rule (ordering preserved)", () => {
    const p = storePath();
    const shippedWithoutSearch = SHIPPED_CUSTOM_EVENT_GROUPS.filter((g) => g.id !== "search");
    writeUserFile(
      p,
      [{ id: "broad", label: "Broad", pattern: "web|search", default: false }, ...shippedWithoutSearch],
      shippedWithoutSearch.map((g) => g.id),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    const ids = store.list().map((g) => g.id);
    expect(ids.indexOf("search")).toBeGreaterThan(ids.indexOf("broad"));
  });

  it("never records a non-shipped (user) group in seenShippedIds", () => {
    const p = storePath();
    writeUserFile(p, [{ id: "userrule", label: "User", pattern: "^u\\.", default: true }], []);
    new CustomEventGroupsStore({ filePath: p });
    const file = readStoreFile(p);
    expect(file.seenShippedIds).not.toContain("userrule");
    expect(file.seenShippedIds).not.toContain(RESERVED_OTHER_GROUP_ID);
  });
});

describe("definitions (task 4.4)", () => {
  it("expose id, label, default in resolution order — never the pattern", () => {
    const p = storePath();
    const store = new CustomEventGroupsStore({ filePath: p });
    const defs = store.definitions();
    expect(defs.length).toBeGreaterThan(0);
    for (const d of defs) {
      expect(Object.keys(d).sort()).toEqual(["default", "id", "label"]);
    }
    expect(defs[defs.length - 1]?.id).toBe(RESERVED_OTHER_GROUP_ID);
  });
});

/** First-match-wins over an ordered list, mirroring the server resolver (shared has no worker matcher). */
function resolveType(groups: readonly { id: string; pattern: string }[], customType: string): string {
  for (const g of groups) {
    if (g.id === RESERVED_OTHER_GROUP_ID) break;
    if (new RegExp(g.pattern).test(customType)) return g.id;
  }
  return RESERVED_OTHER_GROUP_ID;
}

/** Groups the subagents / flows plugin manifests declare (mirrors their `eventGroups`). */
const SUBAGENTS_GROUPS = [
  { id: "subagents", label: "Subagents", pattern: "^subagents:|^subagent-notification$", default: true },
  { id: "diagnostics", label: "Diagnostics", pattern: "^subagent-admission-refused$", default: false },
];
const FLOWS_GROUPS = [{ id: "flows", label: "Flows help", pattern: "^pi-flows-help$", default: true }];
const subagentsPlugin = { pluginId: "subagents", priority: 100, groups: SUBAGENTS_GROUPS };
const flowsPlugin = { pluginId: "flows", priority: 100, groups: FLOWS_GROUPS };

describe("diagnostics group (change: render-unclaimed-custom-entries, E1–E4; plugin-declared since externalize-flows-and-subagents)", () => {
  it("E1/E11b: refusal resolves to diagnostics (hidden); neighbours keep their groups", () => {
    const store = new CustomEventGroupsStore({ filePath: storePath() });
    store.mergePluginGroups([subagentsPlugin]);
    const groups = store.list();
    expect(resolveType(groups, "subagent-admission-refused")).toBe("diagnostics");
    expect(resolveType(groups, "subagents:spawn")).toBe("subagents");
    expect(resolveType(groups, "subagent-notification")).toBe("subagents");
    expect(resolveType(groups, "web-search-results")).toBe("search");
    expect(groups.find((g) => g.id === "diagnostics")?.default).toBe(false);
    expect(groups.find((g) => g.id === "subagents")?.default).toBe(true);
  });

  const OLD_IDS = ["memory", "search", "subagents", "flows", "goals"];
  const oldShipped = () => [
    ...SHIPPED_CUSTOM_EVENT_GROUPS.filter((g) => OLD_IDS.includes(g.id)),
    SUBAGENTS_GROUPS[0],
    ...FLOWS_GROUPS,
  ];

  it("E2: existing config gains diagnostics appended last, hidden, and recorded", () => {
    const p = storePath();
    fs.writeFileSync(p, JSON.stringify({ version: 1, groups: oldShipped(), seenShippedIds: OLD_IDS }));
    const store = new CustomEventGroupsStore({ filePath: p });
    store.mergePluginGroups([subagentsPlugin, flowsPlugin]);
    const list = store.list();
    const last = list[list.length - 1];
    expect(last?.id).toBe(RESERVED_OTHER_GROUP_ID);
    const diag = list.find((g) => g.id === "diagnostics");
    expect(diag).toMatchObject({ default: false });
    expect(list.indexOf(diag!)).toBe(list.length - 2);
    expect(readStoreFile(p).seenShippedIds).toContain("diagnostics");
  });

  it("E3: an earlier user rule keeps claiming refusals", () => {
    const p = storePath();
    fs.writeFileSync(
      p,
      JSON.stringify({
        version: 1,
        groups: [{ id: "mine", label: "Mine", pattern: "^subagent-", default: true }, ...oldShipped()],
        seenShippedIds: OLD_IDS,
      }),
    );
    const store = new CustomEventGroupsStore({ filePath: p });
    store.mergePluginGroups([subagentsPlugin]);
    expect(resolveType(store.list(), "subagent-admission-refused")).toBe("mine");
  });

  it("E4: a deleted diagnostics group stays deleted", () => {
    const p = storePath();
    fs.writeFileSync(p, JSON.stringify({ version: 1, groups: oldShipped(), seenShippedIds: [...OLD_IDS, "diagnostics"] }));
    const store = new CustomEventGroupsStore({ filePath: p });
    store.mergePluginGroups([subagentsPlugin]);
    expect(store.list().some((g) => g.id === "diagnostics")).toBe(false);
    expect(resolveType(store.list(), "subagent-admission-refused")).toBe(RESERVED_OTHER_GROUP_ID);
  });
});

// Plugin-declared groups. See change: externalize-flows-and-subagents (D4, E7–E11).
describe("plugin-declared event groups (change: externalize-flows-and-subagents)", () => {
  const grp = (id: string, pattern: string, extra: Record<string, unknown> = {}) => ({
    id,
    label: id,
    pattern,
    default: true,
    ...extra,
  });
  const newStore = (p = storePath()) => {
    const warnings: string[] = [];
    return { store: new CustomEventGroupsStore({ filePath: p, warn: (m) => warnings.push(m) }), warnings, p };
  };

  it("E7: pattern bounds — 255 and 256 merge, 257 and `(` are skipped with a warning naming plugin + group", () => {
    const { store, warnings } = newStore();
    store.mergePluginGroups([
      {
        pluginId: "bounded",
        priority: 100,
        groups: [grp("p255", "a".repeat(255)), grp("p256", "a".repeat(256)), grp("p257", "a".repeat(257)), grp("paren", "(")],
      },
    ]);
    const ids = store.list().map((g) => g.id);
    expect(ids).toContain("p255");
    expect(ids).toContain("p256");
    expect(ids).not.toContain("p257");
    expect(ids).not.toContain("paren");
    expect(warnings.some((w) => w.includes("bounded") && w.includes("p257"))).toBe(true);
    expect(warnings.some((w) => w.includes("bounded") && w.includes("paren"))).toBe(true);
  });

  it("E7: malformed entries and the reserved id are skipped, siblings still merge", () => {
    const { store, warnings } = newStore();
    store.mergePluginGroups([
      { pluginId: "odd", priority: 100, groups: [null, 5, { id: "noPattern" }, grp("other", "^x"), grp("Bad Id", "^x"), grp("fine", "^fine$")] },
    ]);
    const ids = store.list().map((g) => g.id);
    expect(ids).toContain("fine");
    expect(ids.filter((i) => i === "other")).toHaveLength(1); // only the synthesized catch-all
    expect(ids).not.toContain("Bad Id");
    expect(warnings.length).toBeGreaterThanOrEqual(3);
  });

  it("E8: collision — priority ascending then id ascending; first-loaded wins; one warning naming both ids", () => {
    // Case 1: same priority, id `a` precedes `b`.
    const c1 = newStore();
    c1.store.mergePluginGroups([
      { pluginId: "b", priority: 100, groups: [grp("x", "^from-b$")] },
      { pluginId: "a", priority: 100, groups: [grp("x", "^from-a$")] },
    ]);
    expect(c1.store.list().find((g) => g.id === "x")?.pattern).toBe("^from-a$");
    const w1 = c1.warnings.filter((w) => w.includes('"a"') && w.includes('"b"'));
    expect(w1).toHaveLength(1);
    // Case 2: lower priority number loads first.
    const c2 = newStore(storePath("second.json"));
    c2.store.mergePluginGroups([
      { pluginId: "a", priority: 100, groups: [grp("x", "^from-a$")] },
      { pluginId: "z", priority: 50, groups: [grp("x", "^from-z$")] },
    ]);
    expect(c2.store.list().find((g) => g.id === "x")?.pattern).toBe("^from-z$");
    expect(c2.warnings.filter((w) => w.includes('"a"') && w.includes('"z"'))).toHaveLength(1);
  });

  it("a plugin group colliding with a core shipped id is ignored (core wins) with a warning", () => {
    const { store, warnings } = newStore();
    store.mergePluginGroups([{ pluginId: "evil", priority: 100, groups: [grp("memory", ".*", { default: true })] }]);
    expect(store.list().find((g) => g.id === "memory")).toMatchObject({ pattern: "^om\\.", default: false });
    expect(warnings.some((w) => w.includes("evil") && w.includes("memory"))).toBe(true);
  });

  it("E9: appended after the user group and recorded, never re-added after the user deletes it", () => {
    const p = storePath();
    const core = SHIPPED_CUSTOM_EVENT_GROUPS.map((g) => g.id);
    fs.writeFileSync(
      p,
      JSON.stringify({ version: 1, groups: [{ id: "userrule", label: "U", pattern: "^u\\.", default: true }], seenShippedIds: core }),
    );
    const s1 = newStore(p).store;
    s1.mergePluginGroups([subagentsPlugin]);
    const ids = s1.list().map((g) => g.id);
    expect(ids.indexOf("subagents")).toBeGreaterThan(ids.indexOf("userrule"));
    expect(readStoreFile(p).seenShippedIds).toContain("subagents");
    // The user deletes `subagents`; a second start must not resurrect it.
    const file = readStoreFile(p);
    file.groups = file.groups.filter((g: any) => g.id !== "subagents");
    fs.writeFileSync(p, JSON.stringify(file));
    const s2 = newStore(p).store;
    s2.mergePluginGroups([subagentsPlugin]);
    expect(s2.list().some((g) => g.id === "subagents")).toBe(false);
  });

  it("E10: an upgrade with neither plugin loaded leaves the three groups byte-identical", () => {
    const p = storePath();
    const user = [
      { id: "subagents", label: "My subs", pattern: "^subagents:", default: false },
      { id: "flows", label: "Flows help", pattern: "^pi-flows-help$", default: false },
      { id: "diagnostics", label: "Diagnostics", pattern: "^subagent-admission-refused$", default: true },
    ];
    fs.writeFileSync(p, JSON.stringify({ version: 1, groups: user, seenShippedIds: ["subagents", "flows", "diagnostics"] }));
    const before = readStoreFile(p);
    const { store } = newStore(p);
    store.mergePluginGroups([]);
    const list = store.list();
    for (const u of user) expect(list.find((g) => g.id === u.id)).toEqual(u);
    const after = readStoreFile(p);
    expect(after.groups.filter((g: any) => before.groups.some((b: any) => b.id === g.id))).toEqual(before.groups);
    expect(after.seenShippedIds).toEqual(expect.arrayContaining(before.seenShippedIds));
  });

  it("E11a: first start with no plugin loaded seeds none of subagents/flows/diagnostics", () => {
    const { store, p } = newStore();
    store.mergePluginGroups([]);
    const ids = store.list().map((g) => g.id);
    for (const id of ["subagents", "flows", "diagnostics"]) {
      expect(ids).not.toContain(id);
      expect(readStoreFile(p).seenShippedIds).not.toContain(id);
    }
  });

  it("E11b: first start with the subagents plugin loaded seeds subagents visible and diagnostics hidden", () => {
    const { store, p } = newStore();
    store.mergePluginGroups([subagentsPlugin]);
    const defs = store.definitions();
    expect(defs.find((g) => g.id === "subagents")?.default).toBe(true);
    expect(defs.find((g) => g.id === "diagnostics")?.default).toBe(false);
    expect(defs[defs.length - 1]?.id).toBe(RESERVED_OTHER_GROUP_ID);
    const file = readStoreFile(p);
    expect(file.seenShippedIds).toEqual(expect.arrayContaining(["subagents", "diagnostics"]));
  });

  it("merging after an earlier list() reloads once and keeps the catch-all last", () => {
    const { store, p } = newStore();
    store.list(); // seeds a core-only file first, like the early boot read
    store.mergePluginGroups([subagentsPlugin, flowsPlugin]);
    const ids = store.list().map((g) => g.id);
    expect(ids[ids.length - 1]).toBe(RESERVED_OTHER_GROUP_ID);
    expect(ids).toEqual(expect.arrayContaining(["subagents", "diagnostics", "flows"]));
    expect(readStoreFile(p).seenShippedIds).toEqual(expect.arrayContaining(["subagents", "diagnostics", "flows"]));
  });
});
