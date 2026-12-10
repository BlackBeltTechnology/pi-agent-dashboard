// @vitest-environment node
/**
 * `POST /api/kb/resolve-stale`: the admission → reservation → summary → spawn decision table and its guarantees.
 * Folded from openspec/changes/redesign-kb-folder-page-and-stale-resolver/test-plan.md:
 * #E4 #E5 #E6 #E7 #E8 #E9 #X1 #X2 #X3.
 * Exemplars: kb-routes.test.ts, kb-routes-admission.test.ts.
 */
import { mkdtempSync, realpathSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { buildStaleApp, type StaleApp } from "./helpers/stale-harness.js";

const roots: string[] = [];
const apps: StaleApp[] = [];
afterEach(async () => {
  vi.useRealTimers();
  for (const a of apps.splice(0)) await a.app.close();
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
});
const tmp = (): string => {
  const d = realpathSync(mkdtempSync(join(tmpdir(), "kb-resolve-")));
  roots.push(d);
  return d;
};
const build = (o: Parameters<typeof buildStaleApp>[0]): StaleApp => {
  const a = buildStaleApp(o);
  apps.push(a);
  return a;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("E4 decision table: reservation × withDiff × role × subagents", () => {
  type Subagents = true | false | null;
  const rows: Array<{ held: boolean; withDiff: 0 | 36; role: boolean; subagents: Subagents }> = [];
  for (const held of [false, true]) for (const withDiff of [0, 36] as const) for (const role of [true, false]) for (const subagents of [true, false, null] as const) rows.push({ held, withDiff, role, subagents });

  // Each row is answered by the FIRST refusal that applies, in the order the route checks them.
  const refusals: Array<[(r: (typeof rows)[number]) => boolean, number]> = [
    [(r) => r.held, 409],
    [(r) => r.withDiff === 0, 422],
    [(r) => !r.role || r.subagents === false, 412],
  ];
  const expected = (r: (typeof rows)[number]): number => refusals.find(([applies]) => applies(r))?.[1] ?? 200;

  for (const r of rows) {
    it(`held=${r.held} withDiff=${r.withDiff} role=${r.role} subagents=${r.subagents} → ${expected(r)}`, async () => {
      const cwd = tmp();
      const h = build({
        known: [cwd],
        counts: { stale: r.withDiff, withDiff: r.withDiff, noBaseline: 0, agentsFiles: r.withDiff ? 14 : 0 },
        fast: r.role ? undefined : null,
        subagents: r.subagents,
      });
      if (r.held) expect(h.tracker.reserve(cwd).ok).toBe(true);
      const res = await h.post(cwd);
      expect(res.statusCode).toBe(expected(r));
      expect(h.spawn).toHaveBeenCalledTimes(expected(r) === 200 ? 1 : 0);
      if (expected(r) === 409) expect(res.json()).toMatchObject({ running: {} });
      if (expected(r) === 200) expect(res.json()).toMatchObject({ status: "started" });
    });
  }
});

describe("E5 spawn options", () => {
  it("spawns exactly {cwd, name, scope.skills, pluginRef.kbStaleResolver} with no initialPrompt and answers {status, reservation, name}", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    const res = await h.post(cwd);
    expect(res.statusCode).toBe(200);
    const body = res.json() as { status: string; reservation: string; name: string };
    expect(body).toEqual({ status: "started", reservation: body.reservation, name: "KB: resolve 36 stale rows" });
    expect(h.spawn).toHaveBeenCalledTimes(1);
    const arg = h.spawn.mock.calls[0][0] as Record<string, unknown>;
    expect(arg).toEqual({
      cwd,
      name: "KB: resolve 36 stale rows",
      scope: { skills: ["/abs/skills/dox-resolve-stale"] },
      pluginRef: { kbStaleResolver: { reservation: body.reservation } },
    });
    expect(arg).not.toHaveProperty("initialPrompt");
    expect(Object.keys(arg).sort()).toEqual(["cwd", "name", "pluginRef", "scope"]);
  });
});

describe("E6 name cap", () => {
  for (const [withDiff, shown] of [[49, 49], [50, 50], [51, 50], [120, 50]] as const) {
    it(`withDiff ${withDiff} → "KB: resolve ${shown} stale rows"`, async () => {
      const cwd = tmp();
      const h = build({ known: [cwd], counts: { stale: withDiff, withDiff, noBaseline: 0, agentsFiles: 3 } });
      const res = await h.post(cwd);
      expect(res.json()).toMatchObject({ name: `KB: resolve ${shown} stale rows` });
      expect((h.spawn.mock.calls[0][0] as { name: string }).name).toBe(`KB: resolve ${shown} stale rows`);
    });
  }
});

describe("E7 no request text reaches the session", () => {
  it("a body {prompt,name} and a query name=evil appear in neither the spawn options nor the prompt", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    const res = await h.app.inject({
      method: "POST",
      url: `/api/kb/resolve-stale?cwd=${encodeURIComponent(cwd)}&name=evil&prompt=evil`,
      payload: { prompt: "rm -rf /", name: "x", argv: ["--evil"] },
    });
    expect(res.statusCode).toBe(200);
    const spawned = JSON.stringify(h.spawn.mock.calls[0][0]);
    for (const needle of ["rm -rf", "evil", '"name":"x"', "argv"]) expect(spawned).not.toContain(needle);
    // The constant prompt is the only text the session gets, once it resolves under the reservation.
    const { reservation } = res.json() as { reservation: string };
    h.resolve("s-1", reservation);
    expect(h.send.mock.calls).toEqual([["s-1", "/skill:dox-resolve-stale --confirmed"]]);
  });
});

describe("E8 path aliases are one folder", () => {
  it("/repo, /repo/ and a symlink to it answer 409 while the first post is in flight; spawn once", async () => {
    const repo = tmp();
    const link = join(tmp(), "alias");
    symlinkSync(repo, link);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const h = build({ known: [repo], spawn: async () => (await gate, { success: true }) });
    const first = h.post(repo);
    for (let i = 0; i < 200 && h.spawn.mock.calls.length === 0; i++) await sleep(5);
    expect(h.spawn).toHaveBeenCalledTimes(1);
    for (const alias of [repo, `${repo}/`, link]) {
      const res = await h.post(alias);
      expect(res.statusCode, alias).toBe(409);
    }
    release();
    expect((await first).statusCode).toBe(200);
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });
});

describe("E9 a reservation that never resolves expires after 60 s", () => {
  it("409 at 59 s, released at 60 s, next post 200", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd] });
    vi.useFakeTimers({ toFake: ["Date"] });
    expect((await h.post(cwd)).statusCode).toBe(200); // spawn resolved, onSessionResolved never fires
    vi.setSystemTime(Date.now() + 59_000);
    expect((await h.post(cwd)).statusCode).toBe(409);
    vi.setSystemTime(Date.now() + 1_000);
    expect((await h.post(cwd)).statusCode).toBe(200);
    expect(h.spawn).toHaveBeenCalledTimes(2);
    expect(h.lines.some((l) => l.startsWith("warn") && l.includes("reservation expired"))).toBe(true);
  });
});

describe("X1 spawn failure releases the reservation", () => {
  it("{success:false} → error body, warn log with the reason, and the next post is accepted", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd], spawn: async () => ({ success: false, message: "no pi binary" }) });
    const res = await h.post(cwd);
    expect(res.statusCode).toBe(502);
    expect(res.json()).toEqual({ error: "no pi binary" });
    expect(h.lines.some((l) => l.startsWith("warn") && l.includes("no pi binary"))).toBe(true);
    expect(h.tracker.runningFor(cwd)).toBeNull();
    h.spawn.mockResolvedValueOnce({ success: true });
    expect((await h.post(cwd)).statusCode).toBe(200);
  });

  it("a throwing spawn answers 500 with an error log and also releases", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd], spawn: async () => Promise.reject(new Error("spawn exploded")) });
    const res = await h.post(cwd);
    expect(res.statusCode).toBe(500);
    expect(h.lines.some((l) => l.startsWith("error") && l.includes("spawn exploded"))).toBe(true);
    expect(h.tracker.runningFor(cwd)).toBeNull();
  });
});

describe("X2 the summary worker throws during the post", () => {
  it("5xx, nothing spawned, reservation released", async () => {
    const cwd = tmp();
    const h = build({
      known: [cwd],
      runner: { run: async () => Promise.reject(new Error("git exploded")), shutdown: async () => {}, liveCount: () => 0 },
    });
    const res = await h.post(cwd);
    expect(res.statusCode).toBe(500);
    expect(res.json()).toEqual({ error: "git exploded" });
    expect(h.spawn).not.toHaveBeenCalled();
    expect(h.tracker.runningFor(cwd)).toBeNull();
  });
});

describe("X3 concurrent posts", () => {
  it("two posts before the first spawn resolves: one 200, one 409, one spawn", async () => {
    const cwd = tmp();
    const h = build({ known: [cwd], spawn: async () => (await sleep(40), { success: true }) });
    const results = await Promise.all([h.post(cwd), h.post(cwd)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(h.spawn).toHaveBeenCalledTimes(1);
  });
});
