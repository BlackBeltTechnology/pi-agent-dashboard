import { describe, expect, it } from "vitest";
import { brief, check, config, create, type Event, type Files, type Json, link, move, regenerateAll, rules, type TicketSpec, text, tree, unlink } from "./helpers/fixture.js";
import { checkLanding } from "./helpers/git.js";

const CONFIG = "tickets/config.yaml";
const states = (c: Json, map: Record<string, string>, entries: Json[]) => {
  c.workflow.states.push(...entries);
  Object.assign(c.workflow.category, map);
};
const cfgText = (cfg: Json) => text(tree({ config: cfg, tickets: {} }), CONFIG);
/** The same tree under another config, derived files left alone. */
const under = (files: Files, cfg: Json): Files => new Map(files).set(CONFIG, cfgText(cfg));
const renameState = (c: Json, from: string, to: string, formerly = [from]) => {
  const at = c.workflow.states.findIndex((s: Json) => (s.name ?? s) === from);
  c.workflow.states[at] = { name: to, formerly };
  for (const map of [c.workflow.category, c.workflow.labels]) {
    if (from in map) map[to] = map[from];
    delete map[from];
  }
  for (const key of ["initial", "start", "ready"]) if (c.workflow[key] === from) c.workflow[key] = to;
};
const one = (events: Event[], cfg: Json, spec: TicketSpec = {}) => tree({ config: cfg, tickets: { "T-1": { events, ...spec } } });
const IMPORTED = { imported_from: "https://x.example/1" };

describe("retired states and relations", () => {
  const cfg = config((c) => {
    states(c, { blocked: "in-progress" }, [{ name: "blocked", retired: true }]);
    c.relations[0] = { name: "blocks", inverse: "blocked_by", retired: true };
  });
  const both = (before: Event[], after: Event[]) => {
    const head = one(after, cfg);
    const [withBase, without] = [checkLanding(one(before, cfg), head), check(head)];
    expect(brief(without)).toEqual(brief(withBase));
    return brief(withBase);
  };

  it("lets history pass through one (E73)", () => {
    const start = [create(), move("todo", "in-progress")];
    const into = move("in-progress", "blocked");
    expect(both(start, [...start, into, move("blocked", "todo")])).toEqual([]);
    expect(both(start, [...start, into])).toEqual(["name-retired T-1/ticket.md"]);
  });
  it("repairs by a move or by two unlinks (E205)", () => {
    const stuck = [create(), move("todo", "blocked")];
    for (const to of ["backlog", "in-progress"]) expect(both(stuck, [...stuck, move("blocked", to)])).toEqual([]);
    expect(both([create()], stuck)).toEqual(["name-retired T-1/ticket.md"]);
    const pair = (undo: boolean, linked = true) =>
      tree({
        config: cfg,
        tickets: {
          "JNG-1": { events: [create(), ...(linked ? [link("blocks", "JNG-2")] : []), ...(undo ? [unlink("blocks", "JNG-2")] : [])] },
          "JNG-2": { events: [create(), ...(linked ? [link("blocked_by", "JNG-1")] : []), ...(undo ? [unlink("blocked_by", "JNG-1")] : [])] },
        },
      });
    expect(checkLanding(pair(false), pair(true))).toEqual([]);
    expect(brief(checkLanding(pair(false, false), pair(false)))).toEqual(["name-retired JNG-1/relations.md", "name-retired JNG-2/relations.md"]);
  });
  it("does not look at the event's date (E203)", () => {
    const outcomes = ["2001-01-01T00:00:00Z", "2099-01-01T00:00:00Z"].map((ts) => {
      const first = create("todo", { ts: "2001-01-01T00:00:00Z" });
      return checkLanding(one([first], cfg), one([first, move("todo", "blocked", { ts })], cfg)).map((d) => [d.rule, d.file, d.message]);
    });
    expect(outcomes[0]).toEqual(outcomes[1]);
    expect(outcomes[0]).toHaveLength(1);
  });
});

describe("retired resolutions", () => {
  const before = config();
  const resolutions = (list: Json[]) => config((c) => (c.resolutions = list));
  const retired = resolutions(["Fixed", { name: "Duplicate", retired: true }, "Won't do"]);
  const closed = [create(), move("todo", "not-planned", { resolution: "Duplicate", id: "AAAAAA", ts: "2027-01-03T10:00:00Z" })];
  const again = move("not-planned", "not-planned", { resolution: "Won't do", id: "BBBBBB", ts: "2027-06-01T10:00:00Z" });

  it("is reported while it is the folded one (E314)", () => {
    expect(checkLanding(one(closed, before), one([...closed, again], retired))).toEqual([]);
    const fresh = checkLanding(one([create()], retired), one(closed, retired));
    expect(fresh).toMatchObject([{ rule: "name-retired", severity: "error", file: "tickets/T-1/ticket.md" }]);
    expect(fresh[0].message).toContain("Duplicate");
    expect(check(one(closed, retired))).toMatchObject([{ rule: "name-retired", severity: "error" }]);
    const repaired = one([...closed, again], retired);
    expect(checkLanding(one([create()], retired), repaired)).toEqual([]);
    expect(text(repaired, "tickets/T-1/ticket.md")).toMatch(/resolution: Won't do\n[\s\S]*resolved: 2027-01-03\n/);
  });

  it("leaves with any move out of the state (E315)", () => {
    const cfg = config((c) => {
      c.resolutions = ["Fixed", { name: "Duplicate", retired: true }];
      states(c, { blocked: "in-progress" }, [{ name: "blocked", retired: true }]);
    });
    const run = (event: Event, list = closed) => {
      const head = one([...list, { id: "BBBBBB", ts: "2027-06-01T10:00:00Z", ...event }], cfg);
      return { found: brief(checkLanding(one(list, cfg), head)), alone: brief(check(head)), ticket: text(head, "tickets/T-1/ticket.md") };
    };
    const reopened = run(move("not-planned", "todo"));
    expect(reopened).toMatchObject({ found: [], alone: [] });
    expect(reopened.ticket).toMatch(/status_category: todo\nresolution:\n[\s\S]*resolved:\n/);
    expect(run(move("not-planned", "in-review")).found).toEqual([]);
    const done = run(move("not-planned", "done", { resolution: "Fixed" }));
    expect(done.found).toEqual([]);
    expect(done.ticket).toMatch(/resolution: Fixed\n[\s\S]*resolved: 2027-01-03\n/);
    const active = [create(), move("todo", "not-planned", { resolution: "Fixed", id: "AAAAAA" })];
    expect(run(move("not-planned", "todo"), active).found).toEqual([]);
    expect(run(move("not-planned", "blocked")).found).toEqual(["name-retired T-1/ticket.md"]);
    expect(run(move("done", "todo")).found).toEqual(["move-from-stale T-1/events.jsonl"]);
  });

  it("must not be deleted while an event names it (E313)", () => {
    const list = { "T-4": { events: closed }, "T-5": { events: [...closed, again] } };
    const base = tree({ config: before, tickets: list });
    const removed = under(base, resolutions(["Fixed", "Won't do"]));
    const files = ["config-name-removed T-4/events.jsonl", "config-name-removed T-5/events.jsonl"];
    expect(brief(checkLanding(base, removed))).toEqual(files);
    expect(brief(check(removed))).toEqual(files.map((f) => f.replace("config-name-removed", "name-unknown")));
    // `formerly` records renames, never merges ("No name reuse").
    const merged = regenerateAll(under(base, resolutions(["Fixed", { name: "Won't do", formerly: ["Duplicate"] }])));
    expect(brief(checkLanding(base, merged))).toEqual(["name-reused config.yaml"]);
    expect(text(merged, "tickets/T-4/ticket.md")).toContain("resolution: Won't do\n");
  });
});

describe("config edits history depends on", () => {
  const triage = (category: string) => config((c) => states(c, { triage: category }, ["triage"]));
  const qa = (category: string) => config((c) => states(c, { qa: category }, ["qa"]));

  it("freezes the done boundary of a used state (E188, E189)", () => {
    const base = one([create("triage"), move("triage", "todo")], triage("todo"));
    const found = checkLanding(base, under(base, triage("done")));
    expect(found.find((d) => d.rule === "config-edit-dependent")).toMatchObject({ file: CONFIG, message: expect.stringContaining("triage") });
    const passed = one([create(), move("todo", "in-progress"), move("in-progress", "qa"), move("qa", "done")], qa("in-progress"));
    const head = regenerateAll(under(passed, qa("done")));
    expect(brief(checkLanding(passed, head))).toEqual(["config-edit-dependent config.yaml"]);
    expect(checkLanding(passed, head)[0].message).toContain("qa");
    expect(check(head)).toEqual([]);
  });
  it("freezes it through a rename as well (E310)", () => {
    const base = one([create(), move("todo", "qa"), move("qa", "todo")], qa("in-progress"));
    const head = regenerateAll(under(base, config((c) => states(c, { review: "done" }, [{ name: "review", formerly: ["qa"] }]))));
    const found = checkLanding(base, head);
    expect(brief(found)).toEqual(["config-edit-dependent config.yaml"]);
    expect(found[0].message).toContain("`qa`");
  });
  it("keeps the initial state of folders that fold from it (E190, E328)", () => {
    const imported = (events: Event[]) => tree({ config: config((c) => (c.workflow.initial = "backlog")), tickets: { "T-3": { events, static: IMPORTED } } });
    const other = config((c) => (c.workflow.initial = "todo"));
    const idle = imported([{ op: "assign", assignee: "" }]);
    const found = checkLanding(idle, regenerateAll(under(idle, other)));
    expect(brief(found)).toEqual(["config-edit-dependent config.yaml"]);
    expect(found[0].message).toContain("T-3");
    const moved = imported([move("backlog", "todo")]);
    expect(checkLanding(moved, regenerateAll(under(moved, other)))).toEqual([]);
    const renamed = config((c) => {
      c.workflow.initial = "backlog";
      renameState(c, "backlog", "open");
    });
    const start = tree({ config: config((c) => (c.workflow.initial = "backlog")), tickets: { "T-1": { events: [create("backlog")] }, "T-3": { events: [{ op: "assign", assignee: "" }], static: IMPORTED } } });
    const head = regenerateAll(under(start, renamed));
    expect(checkLanding(start, head)).toEqual([]);
    for (const key of ["T-1", "T-3"]) expect(text(head, `tickets/${key}/ticket.md`)).toContain("status: open\n");
  });

  it("protects prefixes, pairs, types and priorities in use only (E191)", () => {
    const base = tree({
      config: config((c) => {
        c.local_prefixes = ["T", "OPS", "UNUSED"];
        c.types.push("Spike", "Chore");
        c.priorities.push("P9", "P8");
      }),
      tickets: {
        "JNG-1": { events: [create(), link("blocks", "OPS-1"), link("blocks", "T-1")], static: { type: "Spike", priority: "P9" } },
        "OPS-1": { events: [create(), link("is_blocked_by", "JNG-1")] },
        "T-1": { events: [create(), link("is_blocked_by", "JNG-1")], static: { type: "Spike" } },
      },
    });
    const run = (change: (c: Json) => void) => {
      const cfg = config((c) => {
        c.local_prefixes = ["T", "OPS", "UNUSED"];
        c.types.push("Spike", "Chore");
        c.priorities.push("P9", "P8");
        change(c);
      });
      return checkLanding(base, regenerateAll(under(base, cfg)));
    };
    const onConfig = (change: (c: Json) => void) => run(change).filter((d) => d.file === CONFIG);
    const without = (list: Json[], name: string) => list.splice(list.indexOf(name), 1);
    expect(onConfig((c) => (c.prefix = "JNX"))).toMatchObject([{ rule: "config-edit-dependent", message: expect.stringMatching(/`JNG`.*JNG-1/) }]);
    expect(onConfig((c) => without(c.local_prefixes, "OPS"))).toMatchObject([{ rule: "config-edit-dependent", message: expect.stringMatching(/`OPS`/) }]);
    expect(onConfig((c) => (c.relations[0].inverse = "held_by")).map((d) => d.rule)).toEqual(["config-edit-dependent"]);
    expect(run((c) => (c.relations[0] = { name: "prevents", inverse: "held_by", formerly: ["blocks"], inverse_formerly: ["is_blocked_by"] }))).toEqual([]);
    expect(brief(run((c) => without(c.types, "Spike")))).toEqual(["name-unknown JNG-1/ticket.md", "name-unknown T-1/ticket.md", "config-name-removed config.yaml"]);
    expect(brief(run((c) => without(c.priorities, "P9")))).toEqual(["name-unknown JNG-1/ticket.md", "config-name-removed config.yaml"]);
    for (const change of [(c: Json) => without(c.local_prefixes, "UNUSED"), (c: Json) => (c.relations[1].inverse = "copied_by"), (c: Json) => without(c.types, "Chore"), (c: Json) => without(c.priorities, "P8")]) {
      expect(run(change)).toEqual([]);
    }
  });
});

describe("names against the base", () => {
  const withReview = (entry: Json, more: Json[] = []) =>
    config((c) => {
      c.workflow.states[3] = entry;
      const name = entry.name ?? entry;
      for (const map of [c.workflow.category, c.workflow.labels]) {
        map[name] = map["in-review"];
        if (name !== "in-review") delete map["in-review"];
      }
      states(c, Object.fromEntries(more.map((m) => [m.name ?? m, "in-progress"])), more);
    });

  it("reports a reused or dropped former name (E200)", () => {
    const base = one([create(), move("todo", "qa", { id: "AAAAAA" })], withReview({ name: "review", formerly: ["qa"] }));
    const reused = checkLanding(base, regenerateAll(under(base, withReview("review", ["qa"]))));
    expect(brief(reused)).toEqual(["name-reused config.yaml"]);
    expect(reused[0].message).toContain("`qa`");
    const dropped = under(base, withReview("review"));
    expect(checkLanding(base, dropped)).toMatchObject([{ rule: "config-name-removed", eventId: "AAAAAA" }]);
    expect(check(dropped)).toMatchObject([{ rule: "name-unknown", eventId: "AAAAAA" }]);
    expect(checkLanding(base, base)).toEqual([]);
  });

  it("reports a former name given to another entry, and a merge (E337)", () => {
    const list = [create(), move("todo", "in-progress"), move("in-progress", "qa"), move("qa", "review"), move("review", "done")];
    const base = one(list, withReview({ name: "review", formerly: ["qa"] }, ["testing"]));
    const rehomed = regenerateAll(under(base, withReview("review", [{ name: "testing", formerly: ["qa"] }])));
    const found = checkLanding(base, rehomed);
    expect(brief(found)).toEqual(["name-reused config.yaml"]);
    expect(found[0].message).toContain("`qa`");
    expect(check(rehomed)).toEqual([]);
    const merged = regenerateAll(under(base, withReview({ name: "testing", formerly: ["review", "qa"] })));
    expect(rules(checkLanding(base, merged))).toEqual(["name-reused"]);
    expect(text(merged, "tickets/T-1/ticket.md")).toContain("status: done\n");
  });

  it("reports the initial state merged into another one (E338)", () => {
    const initial = (state: string) => config((c) => (c.workflow.initial = state));
    const base = tree({ config: initial("backlog"), tickets: { "T-1": { events: [create("backlog")] }, "T-3": { events: [{ op: "assign", assignee: "" }], static: IMPORTED } } });
    const merged = config((c) => {
      c.workflow.states.splice(0, 2, { name: "todo", formerly: ["backlog"] });
      delete c.workflow.category.backlog;
      delete c.workflow.labels.backlog;
    });
    expect(brief(checkLanding(base, under(base, merged)))).toEqual(["derived-mismatch T-1/ticket.md", "derived-mismatch T-3/ticket.md", "name-reused config.yaml"]);
  });

  it("resolves no chain across entries (E339)", () => {
    const base = one([create(), move("todo", "a", { id: "AAAAAA" })], withReview({ name: "b", formerly: ["a"] }));
    const short = under(base, withReview({ name: "c", formerly: ["b"] }));
    const found = checkLanding(base, short);
    expect(found).toMatchObject([{ rule: "config-name-removed", eventId: "AAAAAA" }]);
    expect(found[0].message).toContain("`a`");
    expect(check(short)).toMatchObject([{ rule: "name-unknown", eventId: "AAAAAA" }]);
    const chained = checkLanding(base, under(base, withReview({ name: "b", formerly: ["a"] }, [{ name: "c", formerly: ["b"] }])));
    expect(brief(chained)).toEqual(["name-reused config.yaml"]);
    expect(chained[0].message).toContain("`b`");
  });

  it("follows a state from rename to deletion (E340)", () => {
    const testing = (extra: object) => config((c) => states(c, { testing: "in-progress" }, [{ name: "testing", formerly: ["qa"], ...extra }]));
    const s0 = tree({
      config: config((c) => states(c, { qa: "in-progress" }, ["qa"])),
      tickets: { "T-5": { events: [create(), move("todo", "in-progress"), move("in-progress", "qa"), move("qa", "done")] }, "T-6": { events: [create(), move("todo", "in-progress"), move("in-progress", "qa")] } },
    });
    const s1 = regenerateAll(under(s0, testing({})));
    expect(checkLanding(s0, s1)).toEqual([]);
    expect(text(s1, "tickets/T-6/ticket.md")).toContain("status: testing\n");
    const s2 = under(s1, testing({ retired: true }));
    expect(brief(checkLanding(s1, s2))).toEqual(["name-retired T-6/ticket.md"]);
    const s3 = checkLanding(s2, under(s2, config()));
    expect(brief(s3)).toEqual(["config-name-removed T-5/events.jsonl", "config-name-removed T-5/events.jsonl", "config-name-removed T-6/events.jsonl"]);
    expect(s3[0].message).toMatch(/retired: true.*formerly/);
    expect(checkLanding(s2, under(s2, testing({})))).toEqual([]);
    // Folding `testing` into the live state `in-review` is a merge, not a rename.
    const s5 = regenerateAll(under(s2, withReview({ name: "in-review", formerly: ["testing", "qa"] })));
    expect(rules(checkLanding(s2, s5))).toEqual(["name-reused"]);
    expect(text(s5, "tickets/T-6/ticket.md")).toContain("status: in-review\n");
  });

  it("tells a rename from a removal in current files (E342)", () => {
    const open = config((c) => {
      renameState(c, "backlog", "open");
      c.workflow.initial = "backlog";
    });
    const reference = checkLanding(tree({ tickets: {} }), tree({ config: open, tickets: {} }));
    expect(brief(reference)).toEqual(["name-former config.yaml"]);
    expect(reference[0].message).toContain("`open`");
    const story: TicketSpec = { static: { type: "Story" } };
    const typed = tree({ tickets: { "T-1": story, "T-2": story } });
    const renamed = checkLanding(typed, under(typed, config((c) => (c.types[1] = { name: "UserStory", formerly: ["Story"] }))));
    expect(brief(renamed)).toEqual(["name-former T-1/ticket.md", "name-former T-2/ticket.md"]);
    expect(renamed.every((d) => d.message.includes("UserStory"))).toBe(true);
    const pair = tree({ tickets: { "JNG-10": { events: [create(), link("blocks", "JNG-20")] }, "JNG-20": { events: [create(), link("is_blocked_by", "JNG-10")] } } });
    const inverse = checkLanding(pair, under(pair, config((c) => (c.relations[0] = { name: "blocks", inverse: "blocked_by", inverse_formerly: ["is_blocked_by"] }))));
    expect(new Set(brief(inverse))).toEqual(new Set(["derived-mismatch JNG-20/relations.md"]));
  });
});

