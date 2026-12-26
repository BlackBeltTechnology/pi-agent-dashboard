// @vitest-environment node
/**
 * /api/sim/* routes (test-plan X12, X13, E32, E33 + review flows).
 * See change: add-self-improvement-memory.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { ROUTE_TIERS, routeTier } from "@blackbelt-technology/pi-dashboard-shared/route-tiers.js";
import { createAttempt, sha1, writeDraft } from "@blackbelt-technology/pi-dashboard-sim-extension/core";
import Fastify, { type FastifyInstance } from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { mountSimRoutes } from "../sim-routes.js";

const apps: FastifyInstance[] = [];
afterEach(async () => {
  for (const a of apps.splice(0)) await a.close();
});

function repo(): string {
  const root = path.join(realpathSync(mkdtempSync(path.join(tmpdir(), "sim-rt-"))), "p");
  mkdirSync(path.join(root, ".pi/skills/x"), { recursive: true });
  writeFileSync(path.join(root, ".pi/skills/x/SKILL.md"), "x");
  execFileSync("git", ["init", "-q"], { cwd: root });
  return root;
}

function world() {
  const r = repo();
  const home = realpathSync(mkdtempSync(path.join(tmpdir(), "sim-home-")));
  const agent = path.join(home, ".pi", "agent");
  mkdirSync(agent, { recursive: true });
  const app = Fastify();
  apps.push(app);
  mountSimRoutes(app, { agentDir: agent, knownCwds: () => [r], homeDir: home });
  const rec = (name = "P", over: Record<string, unknown> = {}) =>
    createAttempt(
      { problem: { name }, what: "w", files: [".pi/skills/x/SKILL.md"], rationale: "r", predicted: [{ kind: "signature", value: "err:bash:enoent" }], ...over },
      { cwd: r, agentDir: agent, homeDir: home, trust: "agent", provenance: { model: "faux-1" } },
    );
  const q = (extra = "") => `cwd=${encodeURIComponent(r)}${extra}`;
  return { r, agent, home, app, rec, q };
}

describe("reads", () => {
  it("lists project problems with queues and summary; detail has a timeline", async () => {
    const w = world();
    const a = w.rec("P").attempt;
    w.rec("Q");
    writeDraft(w.agent, sha1(w.r), { path: "AGENTS.md", scope: "project", tool: "edit", provenance: { projectName: "p" } });
    const res = await w.app.inject({ method: "GET", url: `/api/sim/problems?${w.q()}` });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.problems).toHaveLength(2);
    expect(body.summary).toEqual({ problems: 2, pending: 2, unlinked: 1 });
    const d = await w.app.inject({ method: "GET", url: `/api/sim/problems/${a.problemId}?${w.q()}` });
    expect(d.json().problem.timeline[0]).toMatchObject({ id: a.id, provenance: { model: "faux-1" }, predictions: [{ result: "pending" }] });
  });

  it("global scope works without a cwd", async () => {
    const w = world();
    const res = await w.app.inject({ method: "GET", url: "/api/sim/problems?scope=global" });
    expect(res.statusCode).toBe(200);
    expect(res.json().problems).toEqual([]);
  });
});

describe("X13 access", () => {
  it("unknown cwd → 403; missing cwd on project scope → 400; id ../x → 400", async () => {
    const w = world();
    const other = repo();
    expect((await w.app.inject({ method: "GET", url: `/api/sim/problems?cwd=${encodeURIComponent(other)}` })).statusCode).toBe(403);
    expect((await w.app.inject({ method: "GET", url: "/api/sim/problems" })).statusCode).toBe(400);
    expect((await w.app.inject({ method: "GET", url: `/api/sim/problems/${encodeURIComponent("../x")}?${w.q()}` })).statusCode).toBe(400);
    expect((await w.app.inject({ method: "DELETE", url: `/api/sim/unlinked/${encodeURIComponent("../x")}?${w.q()}` })).statusCode).toBe(400);
  });

  it("observe-tier callers cannot write: every /api/sim mutation is operate, reads are observe (E33)", () => {
    const sim = ROUTE_TIERS.filter((t) => t.path.startsWith("/api/sim"));
    expect(sim.length).toBe(11);
    for (const t of sim) expect(t.tier).toBe(t.method === "GET" ? "observe" : "operate");
    expect(routeTier("POST", "/api/sim/events")).toBe("operate");
  });
});

describe("X12 + link / dismiss", () => {
  it("a link body with a secret → 400, no attempt, draft kept", async () => {
    const w = world();
    const d = writeDraft(w.agent, sha1(w.r), { path: ".pi/skills/x/SKILL.md", scope: "project", tool: "edit", provenance: { projectName: "p" } });
    const res = await w.app.inject({
      method: "POST",
      url: `/api/sim/unlinked/${d.id}/link?${w.q()}`,
      payload: { problem: { name: "P" }, rationale: "uses sk-abcdefgh1234", predicted: [{ kind: "signature", value: "err:bash:enoent" }] },
    });
    expect(res.statusCode).toBe(400);
    expect(existsSync(path.join(w.r, ".pi/sim/attempts"))).toBe(false);
    expect((await w.app.inject({ method: "GET", url: `/api/sim/unlinked?${w.q()}` })).json().drafts).toHaveLength(1);
  });

  it("link creates a trust:user attempt; dismiss deletes the draft", async () => {
    const w = world();
    const d1 = writeDraft(w.agent, sha1(w.r), { path: ".pi/skills/x/SKILL.md", scope: "project", tool: "edit", provenance: { projectName: "p" } });
    const d2 = writeDraft(w.agent, sha1(w.r), { path: "AGENTS.md", scope: "project", tool: "edit", provenance: { projectName: "p" } });
    const link = await w.app.inject({
      method: "POST",
      url: `/api/sim/unlinked/${d1.id}/link?${w.q()}`,
      payload: { problem: { name: "P" }, rationale: "root cause", predicted: [{ kind: "signature", value: "err:bash:enoent" }] },
    });
    expect(link.statusCode).toBe(201);
    const [file] = readdirSync(path.join(w.r, ".pi/sim/attempts"));
    expect(JSON.parse(readFileSync(path.join(w.r, ".pi/sim/attempts", file), "utf8")).trust).toBe("user");
    expect((await w.app.inject({ method: "DELETE", url: `/api/sim/unlinked/${d2.id}?${w.q()}` })).statusCode).toBe(204);
    expect((await w.app.inject({ method: "GET", url: `/api/sim/unlinked?${w.q()}` })).json().drafts).toEqual([]);
  });
});

describe("audit fixes", () => {
  it("content-screened attempts are redacted for clients; web-derived stay readable for review", async () => {
    const w = world();
    const web = w.rec("Web", { what: "web fix" }).attempt;
    const ok = w.rec("Secret").attempt;
    const file = path.join(w.r, ".pi/sim/attempts", `${ok.id}.json`);
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), rationale: "token sk-abcdefgh1234 here" }));
    const wf = path.join(w.r, ".pi/sim/attempts", `${web.id}.json`);
    writeFileSync(wf, JSON.stringify({ ...JSON.parse(readFileSync(wf, "utf8")), trust: "web-derived" }));
    const secret = (await w.app.inject({ method: "GET", url: `/api/sim/problems/${ok.problemId}?${w.q()}` })).json().problem.timeline[0];
    expect(secret.rationale).toBe("[withheld]");
    expect(JSON.stringify(secret)).not.toContain("sk-abcdefgh1234");
    expect(secret.withheldReason).toMatch(/secret/);
    const webA = (await w.app.inject({ method: "GET", url: `/api/sim/problems/${web.problemId}?${w.q()}` })).json().problem.timeline[0];
    expect(webA.what).toBe("web fix");
  });

  it("global config refuses out-of-range values with 400, writing nothing", async () => {
    const w = world();
    const res = await w.app.inject({ method: "PUT", url: "/api/sim/config?scope=global", payload: { deliveryBudget: 10_000_000, autoObserve: false } });
    expect(res.statusCode).toBe(400);
    expect(res.json().error).toMatch(/deliveryBudget/);
    expect(existsSync(path.join(w.agent, "sim/config.json"))).toBe(false);
  });

  it("review B2: the pending queue redacts content-screened attempts", async () => {
    const w = world();
    const a = w.rec("Secret").attempt;
    const file = path.join(w.r, ".pi/sim/attempts", `${a.id}.json`);
    writeFileSync(file, JSON.stringify({ ...JSON.parse(readFileSync(file, "utf8")), what: "uses sk-abcdefgh1234 now" }));
    const body = (await w.app.inject({ method: "GET", url: `/api/sim/problems?${w.q()}` })).json();
    expect(JSON.stringify(body)).not.toContain("sk-abcdefgh1234");
    expect(body.pendingQueue[0].what).toBe("[withheld]");
  });

  it("an event body cannot choose its id or add keys", async () => {
    const w = world();
    const a = w.rec("A").attempt;
    const res = await w.app.inject({ method: "POST", url: `/api/sim/events?${w.q()}`, payload: { type: "revert", attempt: a.id, id: "e-zzzzzzzzzz" } });
    expect(res.statusCode).toBe(400);
  });
});

describe("events", () => {
  it("manual outcome, revert, approve and merge go through the core validations", async () => {
    const w = world();
    const a = w.rec("A").attempt;
    const b = w.rec("B").attempt;
    const post = (payload: Record<string, unknown>) => w.app.inject({ method: "POST", url: `/api/sim/events?${w.q()}`, payload });
    expect((await post({ type: "manual-outcome", attempt: a.id, prediction: 0, result: "missed" })).statusCode).toBe(201);
    expect((await post({ type: "manual-outcome", attempt: a.id, prediction: 5, result: "missed" })).statusCode).toBe(400);
    expect((await post({ type: "revert", attempt: a.id })).statusCode).toBe(201);
    expect((await post({ type: "review", attempt: b.id, decision: "approve" })).statusCode).toBe(201);
    expect((await post({ type: "merge", from: a.problemId, into: b.problemId })).statusCode).toBe(201);
    expect((await post({ type: "merge", from: b.problemId, into: a.problemId })).statusCode).toBe(400);
    expect((await post({ type: "revert", attempt: "../x" })).statusCode).toBe(400);
    const list = (await w.app.inject({ method: "GET", url: `/api/sim/problems?${w.q()}` })).json();
    expect(list.problems).toHaveLength(1);
    expect(list.problems[0].attempts).toBe(2);
  });
});

describe("E32 settings", () => {
  it("project PUT keeps unknown keys; global PUT writes <agent-dir>/sim/config.json; invalid globs refused", async () => {
    const w = world();
    mkdirSync(path.join(w.r, ".pi/sim"), { recursive: true });
    writeFileSync(path.join(w.r, ".pi/sim/config.json"), JSON.stringify({ x: 1 }));
    const put = await w.app.inject({ method: "PUT", url: `/api/sim/config?scope=project&${w.q()}`, payload: { harnessGlobs: [".pi/tools/**"] } });
    expect(put.statusCode).toBe(200);
    expect(JSON.parse(readFileSync(path.join(w.r, ".pi/sim/config.json"), "utf8"))).toEqual({ x: 1, harnessGlobs: [".pi/tools/**"] });
    const bad = await w.app.inject({ method: "PUT", url: `/api/sim/config?scope=project&${w.q()}`, payload: { harnessGlobs: ["src/**"] } });
    expect(bad.statusCode).toBe(400);
    const g = await w.app.inject({ method: "PUT", url: "/api/sim/config?scope=global", payload: { deliveryBudget: 8192, harnessGlobs: ["tools/**"] } });
    expect(g.statusCode).toBe(200);
    expect(JSON.parse(readFileSync(path.join(w.agent, "sim/config.json"), "utf8"))).toEqual({ deliveryBudget: 8192, harnessGlobs: ["tools/**"] });
    const get = await w.app.inject({ method: "GET", url: "/api/sim/config?scope=global" });
    expect(get.json().config.deliveryBudget).toBe(8192);
  });
});

// Folded from openspec/changes/redesign-sim-page-and-agent-checks/test-plan.md: #E11 #E12.
describe("names, groups and counts", () => {
  /** Rewrite a stored attempt (a record that came through git, not from `createAttempt`). */
  const patch = (w: ReturnType<typeof world>, id: string, over: Record<string, unknown>) => {
    const f = path.join(w.r, ".pi/sim/attempts", `${id}.json`);
    writeFileSync(f, JSON.stringify({ ...JSON.parse(readFileSync(f, "utf8")), ...over }));
  };
  const list = async (w: ReturnType<typeof world>) => (await w.app.inject({ method: "GET", url: `/api/sim/problems?${w.q()}` })).json();
  const draft = (w: ReturnType<typeof world>) =>
    writeDraft(w.agent, sha1(w.r), { path: "AGENTS.md", scope: "project", tool: "edit", provenance: { projectName: "p" } });

  it("E12 undecided and declined notes keep their name; a screened one returns only the reason", async () => {
    const w = world();
    const undecided = w.rec("Undecided name").attempt;
    const declined = w.rec("Declined name").attempt;
    const screened = w.rec("Screened name", { predicted: [{ kind: "oracle", value: "npm run screened-command" }] }).attempt;
    patch(w, undecided.id, { trust: "web-derived" });
    patch(w, declined.id, { trust: "web-derived" });
    patch(w, screened.id, { rationale: "token sk-abcdefgh1234 here", what: "screened text" });
    const decline = await w.app.inject({ method: "POST", url: `/api/sim/events?${w.q()}`, payload: { type: "review", attempt: declined.id, decision: "decline" } });
    expect(decline.statusCode).toBe(201);
    const body = await list(w);
    const row = (id: string) => body.problems.find((p: { id: string }) => p.id === id);
    expect(row(undecided.problemId)).toMatchObject({ name: "Undecided name", group: "needs", state: "undecided" });
    expect(row(declined.problemId)).toMatchObject({ name: "Declined name", group: "finished", state: "declined" });
    expect(row(screened.problemId)).toMatchObject({ group: "finished", state: "hidden", hiddenReason: expect.stringMatching(/secret/) });
    const details = await Promise.all(
      [undecided, declined, screened].map(async (a) => (await w.app.inject({ method: "GET", url: `/api/sim/problems/${a.problemId}?${w.q()}` })).json().problem),
    );
    expect(details.map((d) => d.name)).toEqual(["Undecided name", "Declined name", undefined]);
    expect(details.map((d) => d.timeline[0].withheldKind)).toEqual(["unreviewed", "declined", "screen"]);
    expect(details[1].timeline[0].what).toBe("w");
    for (const leak of ["Screened name", "screened text", "screened-command", "sk-abcdefgh1234"]) {
      expect(JSON.stringify(body)).not.toContain(leak);
      expect(JSON.stringify(details[2])).not.toContain(leak);
    }
  });

  it("E11 the list counts what needs the user: one undecided note plus four unlinked edits is 5", async () => {
    const w = world();
    patch(w, w.rec("Web").attempt.id, { trust: "web-derived" });
    w.rec("Waiting");
    for (let i = 0; i < 4; i++) draft(w);
    expect(await list(w)).toMatchObject({ needsYou: 5, summary: { problems: 2, unlinked: 4 } });
    const quiet = world();
    for (const n of ["A", "B", "C"]) quiet.rec(n);
    expect(await list(quiet)).toMatchObject({ needsYou: 0, summary: { problems: 3, unlinked: 0 } });
    expect(await list(world())).toMatchObject({ needsYou: 0, summary: { problems: 0, unlinked: 0 } });
  });
});
