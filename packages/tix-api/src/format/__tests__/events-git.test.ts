import { describe, expect, it } from "vitest";
import { checkTree, parseEvents, RULES } from "../index.js";
import { brief, check, config, create, type Event, type Files, type Json, move, rules, type TicketSpec, text, tree } from "./helpers/fixture.js";
import { checkLanding, withRepo } from "./helpers/git.js";

const one = (events: Event[], cfg?: Json, spec: TicketSpec = {}): Files => tree({ config: cfg, tickets: { "T-1": { events, ...spec } } });
const EVENTS = "tickets/T-1/events.jsonl";

describe("create status (E58)", () => {
  const initial = (state: string, edit: (c: Json) => void = () => {}) =>
    config((c) => {
      c.workflow.initial = state;
      edit(c);
    });
  const triage = (c: Json) => {
    c.workflow.states.unshift("triage");
    c.workflow.category.triage = "todo";
  };
  const add = (event: Event, base: Json, head: Json) => checkLanding(tree({ config: base, tickets: {} }), one([event], head), { allowImport: true });

  it("is an error when new, a warning otherwise, free for imports (a–c)", () => {
    const cfg = initial("backlog");
    expect(add(create("in-progress"), cfg, cfg)).toMatchObject([{ rule: "create-status", severity: "error" }]);
    expect(check(one([create("in-progress")], cfg))).toMatchObject([{ rule: "create-status", severity: "warning" }]);
    expect(add(create("in-review", { src: "jira" }), cfg, cfg)).toEqual([]);
  });
  it("accepts the initial state of the base and a former name (d–f)", () => {
    expect(add(create("backlog"), initial("backlog", triage), initial("triage", triage))).toEqual([]);
    expect(add(create("backlog", { ts: "2027-06-01T10:00:00Z" }), initial("backlog", triage), initial("triage", triage))).toEqual([]);
    const renamed = initial("backlog", (c) => (c.workflow.states[0] = { name: "backlog", formerly: ["open"] }));
    expect(check(one([create("open")], renamed))).toEqual([]);
  });
});

describe("same-status moves (E207)", () => {
  const cfg = config((c) => {
    c.resolutions = ["Fixed", "Duplicate", { name: "Won't do", formerly: ["Wont fix"] }];
  });
  const at = (day: string) => ({ ts: `${day}T10:00:00Z` });
  const before = [create(), move("todo", "in-review"), move("in-review", "not-planned", { resolution: "Duplicate", id: "AAAAAA", ...at("2027-01-03") })];
  const run = (event: Event, c = cfg) => {
    const head = one([...before, { id: "BBBBBB", ...at("2027-06-01"), ...event }], c);
    const ticket = text(head, "tickets/T-1/ticket.md");
    return { found: checkLanding(one(before, c), head), resolution: /^resolution: ?(.*)$/m.exec(ticket)?.[1], resolved: /^resolved: ?(.*)$/m.exec(ticket)?.[1] };
  };
  it("replaces the resolution only", () => {
    const same = (resolution?: string) => run(move("not-planned", "not-planned", resolution ? { resolution } : {}));
    expect(same("Duplicate")).toEqual({ found: [], resolution: "Duplicate", resolved: "2027-01-03" });
    expect(same()).toEqual({ found: [], resolution: "", resolved: "2027-01-03" });
    expect(same("Wont fix")).toEqual({ found: [], resolution: "Won't do", resolved: "2027-01-03" });
    expect(same("Zz").found).toMatchObject([{ rule: "name-unknown", eventId: "BBBBBB" }]);
  });
  it("still has to start where the ticket is", () => {
    expect(run(move("done", "not-planned", { resolution: "Won't do" })).found).toMatchObject([{ rule: "move-from-stale", eventId: "BBBBBB" }]);
    const early = run(move("not-planned", "not-planned", { resolution: "Won't do", ...at("2027-01-02") }));
    expect(early.found).toMatchObject([{ rule: "move-from-stale", eventId: "BBBBBB" }]);
    expect(early.resolution).toBe("Duplicate");
  });
  it("reports a retired result on the folder and lets a move repair it", () => {
    const retired = config((c) => {
      c.resolutions = ["Fixed", { name: "Duplicate", retired: true }, "Won't do"];
      c.workflow.states.push({ name: "closed", retired: true });
      c.workflow.category.closed = "done";
    });
    const start = (to: string, resolution: string) => [create(), move("todo", to, { resolution, id: "AAAAAA", ...at("2027-01-03") })];
    const go = (list: Event[], event: Event) => checkLanding(one(list, retired), one([...list, { id: "BBBBBB", ...at("2027-06-01"), ...event }], retired));
    expect(brief(go(start("not-planned", "Won't do"), move("not-planned", "not-planned", { resolution: "Duplicate" })))).toEqual(["name-retired T-1/ticket.md"]);
    expect(brief(go(start("closed", "Fixed"), move("closed", "closed", { resolution: "Won't do" })))).toEqual(["name-retired T-1/ticket.md"]);
    expect(go(start("closed", "Fixed"), move("closed", "todo"))).toEqual([]);
  });
});

it("never reports a backward move (E319)", () => {
  const [plain, imported] = [[create(), move("todo", "done")], [create("in-review", { src: "jira" })]];
  for (const [before, after, spec] of [
    [plain, [...plain, move("done", "todo")], {}],
    [[create()], [create(), move("todo", "in-progress"), move("in-progress", "in-review"), move("in-review", "in-progress")], {}],
  ] as const) {
    expect(checkLanding(one([...before], undefined, spec), one([...after], undefined, spec))).toEqual([]);
    expect(check(one([...after], undefined, spec))).toEqual([]);
  }
  const back = one([...imported, move("in-review", "backlog", { src: "jira" })]);
  expect(check(back)).toEqual([]);
  expect(checkLanding(tree({ tickets: {} }), back, { allowImport: true })).toEqual([]);
  expect(RULES.filter((r) => r.includes("backward"))).toEqual([]);
});

it("reads a CRLF checkout and the committed blobs alike (X16)", () => {
  withRepo((repo) => {
    const files = one([create(), move("todo", "in-progress")]);
    const rev = repo.commit(files);
    repo.git("config", "core.autocrlf", "true");
    repo.git("rm", "-rq", "--cached", ".");
    repo.git("reset", "-q", "--hard");
    const worktree: Files = new Map([...files.keys()].map((p) => [p, repo.readWorktree(p)]));
    expect(text(worktree, EVENTS)).toContain("\r\n");
    expect(check(worktree)).toEqual([]);
    expect(repo.check(rev)).toEqual([]);
    expect(parseEvents(text(worktree, EVENTS)).events).toEqual(parseEvents(text(files, EVENTS)).events);
    const { adapter, trackedFiles } = repo.ref(rev);
    expect(rules(checkTree(adapter, trackedFiles, { base: repo.ref(rev) }))).toEqual([]);
  });
});
