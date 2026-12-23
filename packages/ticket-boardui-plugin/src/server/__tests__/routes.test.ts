/** Routes over real ticket folders and the real ticket API (test-plan E1–E19, E27–E29, E53, E56, E57, X4, X8). */
import { chmodSync, mkdirSync, readFileSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { openTickets } from "@blackbelt-technology/tix-api/api";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resolveFolderProject } from "../../../../server/src/lib/folder-project.js";
import { boardResult, editFile, fakeApi, type Json, move, rawTicket, removeTempDirs, tempDir, ticketFile, ticketFolder, writeTicket } from "../../__tests__/fixtures/tickets.js";
import { API } from "../routes.js";
import { boardServer, closeBoards } from "./harness.js";

const ROOT_USER = process.getuid?.() === 0;

afterEach(async () => {
  vi.useRealTimers();
  await closeBoards();
  removeTempDirs();
});

const at = (iso: string) => vi.useFakeTimers({ now: new Date(iso), toFake: ["Date"] });
const board = async (cwd: string, query: Record<string, string> = {}) => (await boardServer({ known: [cwd] }).get("board", { cwd, ...query })).body as Json;
const keysOf = (body: Json): string[] => body.cards.map((c: Json) => c.key).sort();

describe("detection", () => {
  it("E1: a tickets/ directory without config.yaml is no ticket folder", async () => {
    const cwd = tempDir();
    mkdirSync(join(cwd, "tickets"));
    const server = boardServer({ known: [cwd] });
    expect(await server.get("summary", { cwd })).toMatchObject({ status: 200, body: { isTicketRepo: false } });
    for (const route of ["board", "header", "ticket"]) {
      expect(await server.get(route, { cwd, key: "T-1" }), route).toMatchObject({ status: 404, body: { code: "not_a_ticket_repo" } });
    }
  });

  it("E2: a symlinked config or tickets/ is not followed", async () => {
    const real = ticketFolder();
    const linkedConfig = tempDir();
    mkdirSync(join(linkedConfig, "tickets"));
    symlinkSync(join(real, "tickets/config.yaml"), join(linkedConfig, "tickets/config.yaml"));
    const linkedTickets = tempDir();
    symlinkSync(join(real, "tickets"), join(linkedTickets, "tickets"));
    const server = boardServer({ known: [linkedConfig, linkedTickets] });
    for (const cwd of [linkedConfig, linkedTickets]) expect((await server.get("summary", { cwd })).body).toEqual({ isTicketRepo: false });
  });

  it("E3: the summary builds nothing and names no count", async () => {
    const cwd = ticketFolder();
    const server = boardServer({ known: [cwd] });
    for (let i = 0; i < 2; i++) expect((await server.get("summary", { cwd })).body).toEqual({ isTicketRepo: true, root: cwd });
    expect(server.index.size).toBe(0);
    expect(server.workers.index).toBe(0);
  });

  it("E5: the marker is found beside 6,322 ticket folders", async () => {
    const cwd = ticketFolder({ tickets: {} });
    for (let i = 1; i <= 6_322; i++) mkdirSync(join(cwd, `tickets/T-${i}`));
    const { "pi-dashboard-plugin": manifest } = JSON.parse(readFileSync(join(import.meta.dirname, "../../../package.json"), "utf8"));
    const sources = [{ pluginId: manifest.id, priority: manifest.priority, projectTypes: manifest.projectTypes }];
    expect((await resolveFolderProject(cwd, sources)).types).toEqual(["tix-tickets"]);
    expect((await boardServer({ known: [cwd] }).get("summary", { cwd })).body.isTicketRepo).toBe(true);
  });

  it("the summary counts open tickets once the board was built", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {}, "T-2": {}, "T-3": { events: [{ op: "create", status: "todo" }, move("todo", "done")] } } });
    const server = boardServer({ known: [cwd] });
    await server.get("board", { cwd });
    expect((await server.get("summary", { cwd })).body.openCount).toBe(2);
  });
});

describe("cards", () => {
  it("E6: carry the fields of tix list, plus counts", async () => {
    const cwd = ticketFolder({
      tickets: {
        "T-1": {
          events: [
            { op: "create", status: "todo" },
            move("todo", "in-progress"),
            { op: "assign", assignee: "Anna Szabó" },
            { op: "link", rel: "parent", key: "T-2" },
            { op: "link", rel: "blocks", key: "T-3" },
          ],
          static: { title: "Fix it", rank: "2000", labels: "[ux, backend]", referenced_modules: "[judo-core]", components: "[api]" },
          comments: ["a", "b", "c"].map((c, i) => `### 2026-11-02 10:0${i} · Levente Kiss · c-${i + 1}\n\n${c}\n`).join("\n"),
        },
      },
    });
    const { cards } = await board(cwd);
    expect(cards).toEqual([
      {
        key: "T-1",
        title: "Fix it",
        status: "in-progress",
        type: "Bug",
        priority: "High",
        assignee: "Anna Szabó",
        rank: 2000,
        created: "2026-11-01",
        resolved: "",
        components: ["api"],
        labels: ["backend", "ux"],
        referenced_modules: ["judo-core"],
        parent: "T-2",
        relationCount: 2,
        commentCount: 3,
      },
    ]);
  });

  it("E7: are built without opening any events.jsonl", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {}, "T-2": {} } });
    for (const key of ["T-1", "T-2"]) {
      // Opening a directory fails, for every user.
      rmSync(ticketFile(cwd, key, "events.jsonl"));
      mkdirSync(ticketFile(cwd, key, "events.jsonl"));
    }
    const body = await board(cwd);
    expect(keysOf(body)).toEqual(["T-1", "T-2"]);
    expect(body.diagnosticsTotal).toBe(0);
  });

  it("E57: read a renamed role key", async () => {
    const schema = JSON.parse(readFileSync(new URL("../../../../tix-api/schemas/ticket.json", import.meta.url), "utf8")) as Json;
    const renamed = structuredClone(schema);
    const rename = (from: string, to: string) => {
      renamed.properties[to] = { ...renamed.properties[from], formerly: [from] };
      delete renamed.properties[from];
      if (Array.isArray(renamed.required)) renamed.required = renamed.required.map((k: string) => (k === from ? to : k));
    };
    rename("priority", "severity");
    rename("labels", "topics");
    const cwd = ticketFolder({
      schemas: { ticket: renamed },
      config: (c) => {
        c.key_roles = { priority: "severity", labels: "topics" };
        c.priorities = ["P1", "P2"];
      },
      tickets: {},
    });
    writeTicket(cwd, "T-1", rawTicket("T-1", "title: x\ntype: Task\nstatus: todo\nseverity: P1\ntopics: [ux]"));
    const body = await board(cwd);
    expect(body.configError).toBeUndefined();
    expect(body.cards[0]).toMatchObject({ priority: "P1", labels: ["ux"] });
  });
});

describe("payload", () => {
  const done = (resolved: string, status = "done") => rawTicket("T-0", `title: x\ntype: Task\npriority: High\nstatus: ${status}\nresolved: ${resolved}`);
  const withDone = (tickets: Record<string, [resolved: string, status?: string]>) => {
    const cwd = ticketFolder({ tickets: {} });
    for (const [key, [resolved, status]] of Object.entries(tickets)) writeTicket(cwd, key, done(resolved, status).replace("T-0", key));
    return cwd;
  };

  it("E8: holds done tickets of the last 14 days, the first day included", async () => {
    at("2026-12-17T23:59:00Z");
    const cwd = withDone({ "T-1": ["2026-12-17"], "T-2": ["2026-12-03"], "T-3": ["2026-12-02"], "T-4": [""] });
    expect(keysOf(await board(cwd))).toEqual(["T-1", "T-2"]);
    expect(keysOf(await board(cwd, { closed: "1" }))).toEqual(["T-1", "T-2", "T-3", "T-4"]);
  });

  it("E9: counts the days in UTC", async () => {
    at("2026-12-17T00:30:00+02:00");
    expect(keysOf(await board(withDone({ "T-1": ["2026-12-02"], "T-2": ["2026-12-01"] })))).toEqual(["T-1"]);
  });

  it("E10: leaves the later done states to closed=1", async () => {
    at("2026-12-17T12:00:00Z");
    const cwd = withDone({ "T-1": ["2026-12-17", "not-planned"] });
    expect(keysOf(await board(cwd))).toEqual([]);
    expect(keysOf(await board(cwd, { closed: "1" }))).toEqual(["T-1"]);
  });

  it("E11: keys= answers for exactly those tickets", async () => {
    at("2026-12-17T12:00:00Z");
    const cwd = withDone({ "T-1": ["2026-11-01"], "T-3": ["", "["], "T-4": ["", "blocked"], "T-5": ["", "todo"], "T-6": ["", "todo"] });
    editFile(join(cwd, "tickets/config.yaml"), "    - duplicate\n", "    - duplicate\n    - name: blocked\n      retired: true\n");
    editFile(join(cwd, "tickets/config.yaml"), "    backlog: todo\n", "    backlog: todo\n    blocked: todo\n");
    const body = await board(cwd, { keys: "T-1,T-2,T-3,T-4,T-5" });
    expect(body.configError).toBeUndefined();
    expect(keysOf(body)).toEqual(["T-1", "T-5"]);
    expect(body.removedKeys).toEqual(["T-2"]);
    expect(body.diagnostics.map((d: Json) => d.key)).toEqual(["T-3", "T-4"]);
  });

  it("keys= refuses what is no list of ticket keys", async () => {
    const cwd = ticketFolder();
    for (const keys of ["", "T-1,", "../x", Array.from({ length: 201 }, (_, i) => `T-${i + 1}`).join(",")]) {
      expect((await boardServer({ known: [cwd] }).get("board", { cwd, keys })).status, keys.slice(0, 20)).toBe(400);
    }
  });
});

describe("broken input", () => {
  it.skipIf(ROOT_USER)("E12, X8: lists the tickets without a card and nothing else", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {}, "T-2": { static: { referenced_modules: "[judo-unknown]" } }, "T-3": { static: { summary: "extra" } } } });
    writeTicket(cwd, "T-4", rawTicket("T-4", "title: [SECRET-WORD\nstatus: todo"));
    writeTicket(cwd, "T-5", rawTicket("T-5", "title: SECRET-WORD\nstatus: triage"));
    writeTicket(cwd, "T-6", rawTicket("T-6", "title: SECRET-WORD\nstatus: todo"));
    chmodSync(ticketFile(cwd, "T-6"), 0o000);
    writeFileSync(join(cwd, "tickets/README.md"), "x");
    const { status, body } = await boardServer({ known: [cwd] }).get("board", { cwd });
    chmodSync(ticketFile(cwd, "T-6"), 0o600);
    expect(status).toBe(200);
    expect(keysOf(body)).toEqual(["T-1", "T-2", "T-3"]);
    expect(body.diagnostics.map((d: Json) => d.key)).toEqual(["T-4", "T-5", "T-6"]);
    expect(body.diagnosticsTotal).toBe(3);
    for (const { message } of body.diagnostics) expect(message).toMatch(/\w/);
    expect(JSON.stringify(body.diagnostics)).not.toContain("SECRET-WORD");
  });

  it("does not repeat a status that is no plain name", async () => {
    const cwd = ticketFolder({ tickets: {} });
    writeTicket(cwd, "T-1", rawTicket("T-1", 'title: x\nstatus: "Some <b>text</b>"'));
    expect((await board(cwd)).diagnostics).toEqual([{ key: "T-1", message: "the status is no active state of the workflow; run `tix validate`" }]);
  });

  it.each([
    [199, 199],
    [200, 200],
    [201, 200],
    [500, 200],
  ])("E13: %i broken tickets give %i entries and the full count", async (total, listed) => {
    const unreadable = Array.from({ length: total }, (_, i) => ({ key: `T-${i + 1}`, reason: "broken" }));
    const cwd = ticketFolder();
    const { body } = await boardServer({ known: [cwd], apiUrl: fakeApi({ board: { result: boardResult([], { unreadable }) } }).url }).get("board", { cwd });
    expect(body.diagnostics).toHaveLength(listed);
    expect(body.diagnosticsTotal).toBe(total);
  });

  it("E16: symlinks are reported, not followed, and have no detail", async () => {
    const cwd = ticketFolder({ tickets: { "T-3": {}, "T-4": {} } });
    const outside = tempDir();
    writeTicket(outside, "T-9", rawTicket("T-9", "title: OUTSIDE\nstatus: todo"));
    mkdirSync(join(cwd, "tickets/T-1"));
    symlinkSync(ticketFile(outside, "T-9"), ticketFile(cwd, "T-1"));
    symlinkSync(join(outside, "tickets/T-9"), join(cwd, "tickets/T-2"));
    symlinkSync(join(cwd, "tickets/T-4/ticket.md"), ticketFile(cwd, "T-3", "relations.md"));
    const server = boardServer({ known: [cwd] });
    const detail = vi.spyOn(server.details, "detail");
    const { body } = await server.get("board", { cwd });
    expect(keysOf(body)).toEqual(["T-4"]);
    expect(body.diagnostics.map((d: Json) => d.key)).toEqual(["T-1", "T-2", "T-3"]);
    expect(JSON.stringify(body)).not.toContain("OUTSIDE");
    for (const key of ["T-1", "T-2", "T-3"]) {
      expect(await server.get("ticket", { cwd, key })).toMatchObject({ status: 404, body: { code: "unreadable_ticket", message: expect.stringMatching(/\w/) } });
    }
    expect(detail).not.toHaveBeenCalled();
  });

  it("the ticket API refuses a symlinked file inside a ticket folder on show too", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {} } });
    const outside = join(tempDir(), "events.jsonl");
    writeFileSync(outside, readFileSync(ticketFile(cwd, "T-1", "events.jsonl")));
    unlinkSync(ticketFile(cwd, "T-1", "events.jsonl"));
    symlinkSync(outside, ticketFile(cwd, "T-1", "events.jsonl"));
    expect((await boardServer({ known: [cwd] }).get("ticket", { cwd, key: "T-1" })).body).toMatchObject({ card: { key: "T-1" }, detailError: "detail_failed", detailCode: "validation-failed" });
  });
});

describe("workflow config", () => {
  const CONFIG = "tickets/config.yaml";
  const SCHEMA = "tickets/.schema/config.json";
  const editSchema = (cwd: string, edit: (schema: Json) => void) => {
    const schema = JSON.parse(readFileSync(join(cwd, SCHEMA), "utf8"));
    edit(schema);
    writeFileSync(join(cwd, SCHEMA), JSON.stringify(schema));
  };
  it.each<[string, (cwd: string) => void, string[]]>([
    ["invalid YAML", (cwd) => writeFileSync(join(cwd, CONFIG), "a: [\n"), [CONFIG]],
    ["no workflow", (cwd) => editFile(join(cwd, CONFIG), /^workflow:\n(?: .*\n)+/m, ""), [CONFIG]],
    ["no repo schema", (cwd) => rmSync(join(cwd, SCHEMA)), [SCHEMA, "tix validate"]],
    ["a repo schema that is no JSON", (cwd) => writeFileSync(join(cwd, SCHEMA), "{"), [SCHEMA, "tix validate"]],
    ["an open repo schema", (cwd) => editSchema(cwd, (s) => (s.additionalProperties = true)), [SCHEMA, "tix validate"]],
    ["a pattern in the repo schema (E56)", (cwd) => editSchema(cwd, (s) => (s.properties.workflow.properties.labels.additionalProperties = { type: "string", pattern: "^([a-z]+-?)*$" })), [SCHEMA, "tix validate"]],
    ["invalid YAML and no repo schema", (cwd) => (rmSync(join(cwd, SCHEMA)), writeFileSync(join(cwd, CONFIG), "a: [\n")), [CONFIG]],
  ])("E14: %s is a config error without cards", async (_name, breakIt, names) => {
    const cwd = ticketFolder();
    breakIt(cwd);
    const { status, body } = await boardServer({ known: [cwd] }).get("board", { cwd });
    expect(status).toBe(200);
    expect(body.cards).toEqual([]);
    expect(body.workflow).toBeUndefined();
    for (const name of names) expect(body.configError).toContain(name);
  });

  it("E14: an unknown key is named", async () => {
    const cwd = ticketFolder({ config: (c) => (c.foo = 1) });
    const { configError } = await board(cwd);
    expect(configError).toContain("tickets/config.yaml");
    expect(configError).toContain("foo");
  });

  it("E15: former names stay on the card, retired states make no column", async () => {
    const cwd = ticketFolder({
      tickets: {},
      config: (c) => {
        c.workflow.states = ["backlog", "todo", "in-progress", { name: "review", formerly: ["in-review"] }, { name: "blocked", retired: true }, "done", "not-planned", "duplicate"];
        delete c.workflow.category["in-review"];
        Object.assign(c.workflow.category, { review: "in-progress", blocked: "todo" });
        delete c.workflow.labels;
        c.priorities = ["High", "Low", { name: "trivial", retired: true }];
      },
    });
    writeTicket(cwd, "T-1", rawTicket("T-1", "title: x\ntype: Task\npriority: High\nstatus: in-review"));
    writeTicket(cwd, "T-2", rawTicket("T-2", "title: x\ntype: Task\npriority: High\nstatus: blocked"));
    writeTicket(cwd, "T-3", rawTicket("T-3", "title: x\ntype: Task\npriority: trivial\nstatus: review"));
    const body = await board(cwd);
    expect(body.cards.map((c: Json) => [c.key, c.status, c.priority])).toEqual([
      ["T-1", "in-review", "High"],
      ["T-3", "review", "trivial"],
    ]);
    expect(body.diagnostics).toEqual([{ key: "T-2", message: "status `blocked` is no active state of the workflow; run `tix validate`" }]);
    expect(body.workflow.states).toEqual(["backlog", "todo", "in-progress", "review", "done", "not-planned", "duplicate"]);
    expect(body.workflow.stateRank).not.toHaveProperty("blocked");
    expect(body.priorities).toEqual(["High", "Low"]);
    expect(body.formerNames).toEqual({ status: { "in-review": "review" }, type: {}, priority: {} });
  });

  it("E53: returns the order of the states and no transitions", async () => {
    const { workflow } = await board(ticketFolder());
    expect(workflow).toMatchObject({
      states: ["backlog", "todo", "in-progress", "in-review", "done", "not-planned", "duplicate"],
      categories: { backlog: "todo", "in-review": "in-progress", duplicate: "done" },
      initial: "backlog",
      start: "in-progress",
      ready: "todo",
      labels: { "in-review": "In review" },
      stateRank: { backlog: 0, todo: 1, "in-progress": 2, "in-review": 3, done: 4, "not-planned": 4, duplicate: 4 },
    });
    expect(workflow).not.toHaveProperty("transitions");
    expect((await board(ticketFolder({ config: (c) => (c.workflow.transitions = { todo: ["done"] }) }))).configError).toContain("transitions");
  });
});

describe("ticket detail", () => {
  it("E17: only a ticket key reaches the ticket API", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {}, "JNG-6440": {} } });
    const server = boardServer({ known: [cwd] });
    const detail = vi.spyOn(server.details, "detail");
    for (const key of ["T-0", "JNG-007", "T-1234567890123456", "../../etc", "jng-1", "JNG-", "JNG-1;rm -rf ~", "JNG-1\n", `T-${"1".repeat(1000)}`, ""]) {
      expect(await server.get("ticket", { cwd, key }), key.slice(0, 30)).toMatchObject({ status: 400, body: { code: "invalid_key" } });
    }
    expect(detail).not.toHaveBeenCalled();
    for (const key of ["JNG-6440", "T-1"]) expect((await server.get("ticket", { cwd, key })).status).toBe(200);
  });

  it("E18, X4: names why there is no detail", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {} } });
    writeTicket(cwd, "T-2", "no frontmatter");
    const server = boardServer({ known: [cwd] });
    expect(await server.get("ticket", { cwd, key: "T-99" })).toMatchObject({ status: 404, body: { code: "unknown-key" } });
    expect(await server.get("ticket", { cwd, key: "T-2" })).toMatchObject({ status: 404, body: { code: "unreadable_ticket", message: expect.stringContaining("T-2") } });
    const detail = server.details.detail.bind(server.details);
    vi.spyOn(server.details, "detail").mockImplementation((...args) => {
      rmSync(join(cwd, "tickets/config.yaml"));
      return detail(...args);
    });
    expect(await server.get("ticket", { cwd, key: "T-1" })).toMatchObject({ status: 404, body: { code: "not_a_ticket_repo" } });
  });

  it("E19: passes the result on, or the card with a typed error", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": {} } });
    const step = async (show: Json, open?: Json) => {
      const api = fakeApi({ board: { result: boardResult() }, show: { "T-1": show } });
      const server = boardServer({ known: [cwd], apiUrl: api.url });
      await server.get("board", { cwd });
      if (open) api.script({ open });
      return server.get("ticket", { cwd, key: "T-1" });
    };
    const result = { title: "x", brandNew: [{ a: 1 }] };
    expect(await step({ result })).toMatchObject({ status: 200, body: { card: { key: "T-1" }, show: result } });
    expect(await step({ ticketError: { code: "unknown-key" } })).toMatchObject({ status: 404, body: { code: "unknown-key" } });
    expect((await step({ ticketError: { code: "validation-failed" } })).body).toMatchObject({ card: { key: "T-1" }, detailError: "detail_failed", detailCode: "validation-failed" });
    expect(await step({}, { ticketError: { code: "not-a-ticket-repo" } })).toMatchObject({ status: 404, body: { code: "not_a_ticket_repo" } });
    const plain = (await step({ error: "boom" })).body;
    expect(plain.detailError).toBe("detail_failed");
    expect(plain).not.toHaveProperty("detailCode");
  });

  it("E19: the result equals a direct show", async () => {
    const cwd = ticketFolder({ tickets: { "T-1": { comments: "### 2026-11-02 10:00 · Levente Kiss · c-1\n\nHello\n" } } });
    const direct = await (await openTickets({ root: cwd, mode: "tree" })).show("T-1");
    expect((await boardServer({ known: [cwd] }).get("ticket", { cwd, key: "T-1" })).body.show).toEqual(JSON.parse(JSON.stringify(direct)));
  });
});

describe("admission", () => {
  it("E28: an unknown folder is refused before anything is read", async () => {
    const cwd = ticketFolder();
    const server = boardServer({ known: [] });
    for (const route of ["summary", "board", "ticket", "header"]) expect((await server.get(route, { cwd, key: "T-1" })).status, route).toBe(403);
    expect(server.workers.index + server.workers.detail).toBe(0);
    expect((await server.get("board", {})).status).toBe(400);
  });

  it("E28: an undecidable admission is 503", async () => {
    const cwd = ticketFolder();
    const server = boardServer({ known: ["/some/other/folder"], admitOptions: { deadlineMs: 0 } });
    for (const route of ["summary", "board", "ticket", "header"]) {
      expect(await server.get(route, { cwd, key: "T-1" }), route).toMatchObject({ status: 503, body: { error: "cwd-admission-unavailable" } });
    }
  });

  it("E29: spellings of one folder share one index", async () => {
    const cwd = ticketFolder();
    const link = join(tempDir(), "b");
    symlinkSync(cwd, link);
    const server = boardServer({ known: [cwd, `${cwd}/`, link] });
    for (const spelling of [cwd, `${cwd}/`, link]) expect((await server.get("board", { cwd: spelling })).body.root).toBe(cwd);
    expect(server.index.size).toBe(1);
  });
});

describe("read-only", () => {
  let cwd: string;
  beforeEach(() => {
    cwd = ticketFolder();
  });
  it("E22: no other method exists", async () => {
    const server = boardServer({ known: [cwd] });
    for (const method of ["POST", "PUT", "PATCH", "DELETE"] as const) {
      for (const route of ["summary", "board", "ticket", "header"]) {
        const res = await server.fastify.inject({ method, url: `${API}/${route}?cwd=${encodeURIComponent(cwd)}` });
        expect([404, 405], `${method} ${route}`).toContain(res.statusCode);
      }
    }
  });
});
