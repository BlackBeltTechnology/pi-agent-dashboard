/**
 * L1 — mock-site load budget: only open mocks are imported, the archive is never watched, `mock-check` measures every document
 * against a budget and writes its record to the per-root build cache (`<root>/node_modules/.vite-mock-site/<rootId>/load/<id>.json`),
 * and `mock-decide accept` needs a current passing record.
 * See change: mock-site-load-budget (test-plan #E1-#E12, #X1-#X3), move-mock-load-record-to-cache (test-plan #E1-#E5, #X1-#X5).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { createServer, type ViteDevServer } from "vite";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { run as decideRun } from "../mock-site/cli.mjs";
import { main as headlessMain } from "../mock-site/headless.mjs";
import { moveMockDir } from "../mock-site/discover.mjs";
import { hashMockDir, loadRecordPath, loadRecordProblem, writeLoadRecord } from "../mock-site/load-record.mjs";
import { budgetOf, DEFAULT_BUDGET, validateOptions } from "../mock-site/options.mjs";
import { mockSite } from "../mock-site/plugin.mjs";
import { cacheDirOf } from "../mock-site/root-id.mjs";
import { rmFixtureRoot } from "./mock-site-fake-launcher";
import { makeFixture } from "./mock-site-fixture";

let root: string;
const mk = (rel: string, body = "export default { title: 'T', category: 'C', frames: [] };\n") => {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
  return p;
};
const decide = (id: string, status: "accepted" | "rejected", note?: string) =>
  mk(`mockups/${id}/decision.json`, JSON.stringify({ status, by: "agent", ...(note ? { note } : {}), at: "2026-12-09T00:00:00Z" }));
beforeEach(() => { root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "ms-load-"))); });
afterEach(() => { rmFixtureRoot(root); });

const loadHook = async (projectRoot: string) => {
  const p = mockSite({ projectRoot }) as any;
  return String(p.load("\0virtual:mock-site/mocks"));
};

describe("open-only virtual module (E1)", () => {
  it("imports open and malformed-decision mocks only; CLOSED lists the decided ones with status, by and note", async () => {
    mk("mockups/2026-12-01-a/mock.tsx");
    mk("mockups/2026-12-02-b/mock.tsx");
    decide("2026-12-02-b", "accepted");
    mk("mockups/2026-12-03-c/mock.tsx");
    decide("2026-12-03-c", "rejected", "too busy");
    mk("mockups/2026-12-04-d/mock.tsx");
    mk("mockups/2026-12-04-d/decision.json", "{not json");
    const code = await loadHook(root);
    expect(code).toContain(JSON.stringify(path.join(root, "mockups/2026-12-01-a/mock.tsx")));
    expect(code).toContain(JSON.stringify(path.join(root, "mockups/2026-12-04-d/mock.tsx")));
    expect(code).not.toContain("2026-12-02-b/mock.tsx");
    expect(code).not.toContain("2026-12-03-c/mock.tsx");
    const closed = JSON.parse(/export const CLOSED = (.*);\n/.exec(code)![1]);
    expect(closed).toEqual([
      { id: "2026-12-03-c", status: "rejected", by: "agent", note: "too busy" },
      { id: "2026-12-02-b", status: "accepted", by: "agent" },
    ]);
  });
});

describe("archive never watched (E3)", () => {
  it("config() ignores openspec/changes/archive and everything below it", async () => {
    const hook = (mockSite({ projectRoot: root }) as any).config;
    const cfg = await (typeof hook === "function" ? hook : hook.handler)({}, {});
    expect(cfg.server.watch.ignored).toEqual(expect.arrayContaining(["**/openspec/changes/archive", "**/openspec/changes/archive/**"]));
  });
});

describe("mock-set changes hot-update open tabs (E2 rewritten: fix-mock-site-stability X8)", () => {
  let server: ViteDevServer | null = null;
  let fx: string | null = null;
  afterEach(async () => {
    if (server) await Promise.race([server.close(), new Promise((r) => setTimeout(r, 5000))]);
    if (fx) rmFixtureRoot(fx);
    server = null; fx = null;
  });
  it("add mock.tsx, write decision.json, unlink a dir: one `update` per 300 ms burst, never `full-reload` (X8)", async () => {
    fx = makeFixture();
    server = await createServer({ configFile: false, logLevel: "silent", plugins: [mockSite({ projectRoot: fx, app: "./mock-site.app.tsx" })], server: { port: 0 } });
    await server.listen();
    // The accepting importer of the virtual module, as an open page loads it.
    const storeModule = fileURLToPath(new URL("../../site/mock-store", import.meta.url));
    await server.transformRequest(`${storeModule}.ts`);
    // Every payload on the client hot channel (Vite 6: environments.client.hot; older: ws), each counted once.
    const sent = new Set<unknown>();
    const tap = (o: { send: (...a: any[]) => unknown } | undefined) => {
      if (!o) return;
      const orig = o.send.bind(o);
      o.send = (...a: any[]) => { if (a[0] && typeof a[0] === "object") sent.add(a[0]); return orig(...a); };
    };
    tap(server.ws as never);
    tap((server as any).environments?.client?.hot);
    const of = (t: string) => [...sent].filter((p) => (p as { type?: string }).type === t);
    const mockA = path.join(fx, "mockups/2026-11-03-a");
    // The seam is the plugin's watcher handler: emit the events the file system would report (chokidar's own timing
    // is environment-dependent; Linux CI missed it). The browser tests cover the real watcher end to end.
    const added = path.join(fx, "mockups/2026-12-20-new/mock.tsx");
    fs.mkdirSync(path.dirname(added), { recursive: true });
    fs.writeFileSync(added, "export default { title: 'N', category: 'C', frames: [] };\n");
    const decision = path.join(mockA, "decision.json");
    fs.writeFileSync(decision, JSON.stringify({ status: "accepted", by: "agent", at: "2026-12-09T00:00:00Z" }));
    // One burst: add + add within 300 ms -> exactly one update.
    server.watcher.emit("add", added);
    server.watcher.emit("add", decision);
    await vi.waitFor(() => expect(of("update").length).toBe(1), { timeout: 10_000, interval: 50 });
    await new Promise((r) => setTimeout(r, 600));
    expect(of("update")).toHaveLength(1);
    // A second burst: the decision changes again.
    server.watcher.emit("change", decision);
    await vi.waitFor(() => expect(of("update").length).toBe(2), { timeout: 10_000, interval: 50 });
    // A third: a served mock dir is unlinked.
    const other = path.join(fx, "mockups/2026-11-02-b");
    fs.rmSync(other, { recursive: true });
    server.watcher.emit("unlinkDir", other);
    await vi.waitFor(() => expect(of("update").length).toBe(3), { timeout: 10_000, interval: 50 });
    expect(of("full-reload")).toHaveLength(0);
  }, 60_000);
});

describe("budget option (E6)", () => {
  it("accepts { requests, ms }, defaults to 700 / 3000, names budget on any other shape", () => {
    expect(budgetOf(validateOptions({ budget: { requests: 500, ms: 2000 } }, "f"))).toEqual({ requests: 500, ms: 2000 });
    expect(budgetOf(validateOptions({}, "f"))).toEqual({ requests: 700, ms: 3000 });
    expect(DEFAULT_BUDGET).toEqual({ requests: 700, ms: 3000 });
    for (const b of [{ requests: "700" }, { requests: 500 }, { requests: 0, ms: 1 }, { requests: 1.5, ms: 1 }, [], 7]) {
      expect(() => validateOptions({ budget: b }, "f"), JSON.stringify(b)).toThrow(/budget/);
    }
  });
});

// ---- mock-check load phase (injected measurement) ----
const ID = "2026-12-09-l";
type Meas = { requests: number; ms: number } | Error;
function deps(m: Record<string, Meas>, page: { problems?: string[]; isoPanes?: string[] } = {}) {
  const thumbed: string[] = [];
  const measured: string[] = [];
  return {
    thumbed, measured,
    inspect: async () => ({ checked: ID, problems: page.problems ?? [], panes: [], isoPanes: page.isoPanes ?? [`${ID}/1/proposed`] }),
    open: async () => ({ health: { completed: 3, failed: 0 }, close: async () => {} }),
    measure: async (_url: string, doc: string) => {
      measured.push(doc);
      const v = m[doc] ?? { requests: 10, ms: 100 };
      if (v instanceof Error) throw v;
      return v;
    },
    thumbs: async (id: string) => { thumbed.push(id); return "thumb ok"; },
  };
}
const loadJson = () => path.join(cacheDirOf(root), "load", `${ID}.json`);
const readLoad = () => JSON.parse(fs.readFileSync(loadJson(), "utf8"));

describe("mock-check load budget (E4, E5)", () => {
  beforeEach(() => { mk(`mockups/${ID}/mock.tsx`); });
  it("requests: 699 and 700 pass, 701 fails naming the pane and the numbers (E4)", async () => {
    for (const [n, code] of [[699, 0], [700, 0], [701, 1]] as const) {
      const d = deps({ [`${ID}/1/proposed`]: { requests: n, ms: 1000 } });
      const r = await headlessMain("check", [ID], root, d);
      expect(r.code, String(n)).toBe(code);
      expect(d.measured).toEqual([ID, `${ID}/1/proposed`]);
      expect(readLoad().pass).toBe(code === 0);
      if (code) expect(r.out).toContain(`${ID}/1/proposed: 701 requests > 700`);
    }
  });
  it("ms: 2999 and 3000 pass, 3001 fails naming the ms (E5)", async () => {
    for (const [ms, code] of [[2999, 0], [3000, 0], [3001, 1]] as const) {
      const r = await headlessMain("check", [ID], root, deps({ [`${ID}/1/proposed`]: { requests: 100, ms } }));
      expect(r.code, String(ms)).toBe(code);
      if (code) expect(r.out).toContain("3001 ms > 3000");
    }
  });
  it("the load record records budget, each document, pass, time and the mock-dir hash", async () => {
    mk(`mockups/${ID}/parts.tsx`, "export const P = 1;\n");
    expect((await headlessMain("check", [ID], root, deps({}))).code).toBe(0);
    const rec = readLoad();
    expect(rec).toMatchObject({ budget: { requests: 700, ms: 3000 }, pass: true, hash: hashMockDir(path.join(root, `mockups/${ID}`)).hash });
    expect(rec.documents).toEqual([{ doc: ID, requests: 10, ms: 100, pass: true }, { doc: `${ID}/1/proposed`, requests: 10, ms: 100, pass: true }]);
    expect(Number.isNaN(Date.parse(rec.at))).toBe(false);
    expect(rec.files).toEqual(["mock.tsx", "parts.tsx"]);
    expect(fs.readdirSync(path.join(root, `mockups/${ID}`)).sort()).toEqual(["mock.tsx", "parts.tsx"]);
  });
});

describe("load record hash scope (E9)", () => {
  it("decision.json never changes the hash; any other file in the mock dir, a data file load.json included, does", () => {
    const dir = path.dirname(mk(`mockups/${ID}/mock.tsx`));
    mk(`mockups/${ID}/parts.tsx`, "a");
    const h = hashMockDir(dir).hash;
    expect(h).toMatch(/^[0-9a-f]{16}$/);
    mk(`mockups/${ID}/decision.json`, "{}");
    expect(hashMockDir(dir).hash).toBe(h);
    mk(`mockups/${ID}/load.json`, '{"at":"2026-12-09T00:00:00Z"}');
    const withData = hashMockDir(dir).hash;
    expect(withData).not.toBe(h);
    mk(`mockups/${ID}/load.json`, '{"at":"2026-12-10T00:00:00Z"}');
    expect(hashMockDir(dir).hash).not.toBe(withData);
    mk(`mockups/${ID}/parts.tsx`, "b");
    expect(hashMockDir(dir).hash).not.toBe(h);
  });
});

describe("review follow-ups (PR #1300)", () => {
  it("an invalid ref returns its usage error (exit 2) instead of throwing", async () => {
    const r = await headlessMain("check", ["bad"], root, deps({}));
    expect(r.code).toBe(2);
  });
  it("a mock edited while it is measured writes no record", async () => {
    mk(`mockups/${ID}/mock.tsx`);
    const d = deps({});
    const measure = d.measure;
    d.measure = async (url: string, doc: string) => { if (doc !== ID) mk(`mockups/${ID}/mock.tsx`, "// edited\n"); return measure(url, doc); };
    const r = await headlessMain("check", [ID], root, d);
    expect(r.code).toBe(1);
    expect(r.out).toContain("changed during");
    expect(fs.existsSync(loadJson())).toBe(false);
  });
  it("a symlink in the mock dir counts: retargeting it changes the hash", () => {
    const dir = path.dirname(mk(`mockups/${ID}/mock.tsx`));
    mk("a.tsx", "a"); mk("b.tsx", "b");
    fs.symlinkSync(path.join(root, "a.tsx"), path.join(dir, "parts.tsx"));
    const h = hashMockDir(dir);
    expect(h.files).toContain("parts.tsx");
    fs.rmSync(path.join(dir, "parts.tsx"));
    fs.symlinkSync(path.join(root, "b.tsx"), path.join(dir, "parts.tsx"));
    expect(hashMockDir(dir).hash).not.toBe(h.hash);
  });
  it("a symlinked mock dir is refused for the record write", () => {
    const real = path.dirname(mk(`elsewhere/${ID}/mock.tsx`));
    fs.mkdirSync(path.join(root, "mockups"), { recursive: true });
    fs.symlinkSync(real, path.join(root, `mockups/${ID}`));
    expect(() => writeLoadRecord(root, ID, path.join(root, `mockups/${ID}`), { budget: DEFAULT_BUDGET, documents: [], pass: true })).toThrow(/symlink/);
    expect(fs.existsSync(loadJson())).toBe(false);
  });
});

describe("closed mocks refused by headless commands (E11)", () => {
  it("mock-check, mock-thumbs, mock-video on an accepted mock exit non-zero naming mock-decide reopen; nothing written", async () => {
    mk(`mockups/${ID}/mock.tsx`);
    decide(ID, "accepted");
    const d = deps({});
    for (const [kind, ref] of [["check", ID], ["thumbs", ID], ["video", `${ID}/1/proposed`]] as const) {
      const r = await headlessMain(kind, [ref], root, d);
      expect(r.code, kind).not.toBe(0);
      expect(r.out, kind).toContain(`mock-decide reopen ${ID}`);
    }
    expect(d.thumbed).toEqual([]);
    expect(d.measured).toEqual([]);
    expect(fs.existsSync(loadJson())).toBe(false);
    expect(fs.existsSync(path.join(root, "node_modules/.vite-mock-site/videos"))).toBe(false);
  });
});

describe("load phase failures (X1, X2, X3)", () => {
  beforeEach(() => { mk(`mockups/${ID}/mock.tsx`); });
  it("a measurement that throws exits non-zero naming the pane; a previous load record stays intact (X1)", async () => {
    fs.mkdirSync(path.dirname(loadJson()), { recursive: true });
    fs.writeFileSync(loadJson(), "PREVIOUS");
    const r = await headlessMain("check", [ID], root, deps({ [`${ID}/1/proposed`]: new Error("boom") }));
    expect(r.code).not.toBe(0);
    expect(r.out).toContain(`${ID}/1/proposed`);
    expect(r.out).toContain("boom");
    expect(fs.readFileSync(loadJson(), "utf8")).toBe("PREVIOUS");
    expect(fs.readdirSync(path.dirname(loadJson())).filter((f) => f.includes(".tmp-"))).toEqual([]);
  });
  it("a Locate problem within budget still writes a passing load record and exits non-zero (X2)", async () => {
    const r = await headlessMain("check", [ID], root, deps({}, { problems: ["NO LOCATE"] }));
    expect(r.code).not.toBe(0);
    expect(r.out).toContain(`NO LOCATE ${ID}`);
    expect(readLoad().pass).toBe(true);
  });
  it("only the budget fails: thumbnails still render, exit non-zero (X3)", async () => {
    const d = deps({ [`${ID}/1/proposed`]: { requests: 900, ms: 100 } });
    const r = await headlessMain("check", [ID], root, d);
    expect(r.code).toBe(1);
    expect(d.thumbed).toEqual([ID]);
    expect(r.out).toContain("thumb ok");
  });
});

// ---- accept gate ----
const passLoad = (dir: string, id = ID) => writeLoadRecord(root, id, dir, { budget: DEFAULT_BUDGET, documents: [], pass: true });

describe("mock-decide accept needs a current passing load record (E7, E8, E10, E12)", () => {
  const decision = () => path.join(root, `mockups/${ID}/decision.json`);
  it("missing, pass:false and stale records refuse naming mock-check <id>; a current pass accepts (E7)", () => {
    const dir = path.dirname(mk(`mockups/${ID}/mock.tsx`));
    mk(`mockups/${ID}/parts.tsx`, "a");
    const refuse = () => {
      const r = decideRun(["accept", ID], root);
      expect(r.code).not.toBe(0);
      expect(r.out).toContain(`mock-check ${ID}`);
      expect(r.out.split("\n")).toHaveLength(1);
      expect(fs.existsSync(decision())).toBe(false);
    };
    refuse(); // missing
    writeLoadRecord(root, ID, dir, { budget: DEFAULT_BUDGET, documents: [], pass: false });
    refuse();
    passLoad(dir);
    mk(`mockups/${ID}/parts.tsx`, "b"); // stale
    refuse();
    passLoad(dir);
    expect(decideRun(["accept", ID], root)).toEqual({ code: 0, out: `accepted ${ID}` });
    expect(JSON.parse(fs.readFileSync(decision(), "utf8")).status).toBe("accepted");
  });
  it("an unchanged mock dir moved to another mock root of the same checkout keeps its record (E8)", () => {
    const dir = path.dirname(mk(`mockups/${ID}/mock.tsx`));
    mk(`mockups/${ID}/parts.tsx`, "a");
    passLoad(dir);
    const dest = path.join(root, `openspec/changes/x/mockups/${ID}`);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(dir, dest);
    expect(decideRun(["accept", ID], root).code).toBe(0);
    expect(fs.existsSync(path.join(dest, "decision.json"))).toBe(true);
  });
  it("a symlinked load record: mock-check refuses to write through it, accept refuses, target untouched (E10)", async () => {
    mk(`mockups/${ID}/mock.tsx`);
    const outside = mk("outside.json", JSON.stringify({ pass: true }));
    fs.mkdirSync(path.dirname(loadJson()), { recursive: true });
    fs.symlinkSync(outside, loadJson());
    const r = await headlessMain("check", [ID], root, deps({}));
    expect(r.code).not.toBe(0);
    expect(r.out).toMatch(/symlink/);
    const a = decideRun(["accept", ID], root);
    expect(a.code).not.toBe(0);
    expect(a.out).toContain(`mock-check ${ID}`);
    expect(fs.readFileSync(outside, "utf8")).toBe(JSON.stringify({ pass: true }));
    expect(fs.existsSync(decision())).toBe(false);
  });
  it("note over 500 characters and an unknown id keep their own errors; nothing written (E12)", () => {
    passLoad(path.dirname(mk(`mockups/${ID}/mock.tsx`)));
    const n = decideRun(["accept", ID, "n".repeat(501)], root);
    expect(n.code).not.toBe(0);
    expect(n.out).toContain("500");
    const u = decideRun(["accept", "2099-01-01-zz"], root);
    expect(u.code).not.toBe(0);
    expect(u.out).toContain("2099-01-01-zz");
    expect(fs.existsSync(decision())).toBe(false);
  });
});

// ---- per-root cached record (change: move-mock-load-record-to-cache) ----
const A = "2026-12-01-a";
const recordOf = (r: string, id = A) => path.join(cacheDirOf(r), "load", `${id}.json`);
const passing = { budget: DEFAULT_BUDGET, documents: [], pass: true };
const mockDirOf = (r: string, id = A) => path.dirname(path.join(r, `mockups/${id}/mock.tsx`));
const mkIn = (r: string, rel: string, body = "export default { title: 'T', category: 'C', frames: [] };\n") => {
  const p = path.join(r, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body);
  return p;
};

describe("cached load record location (E1, E4, E5)", () => {
  it("mock-check writes the record into the per-root cache; the mock dir holds only mock.tsx (E1)", async () => {
    mk(`openspec/changes/foo/mockups/${A}/mock.tsx`);
    const d = { ...deps({}), inspect: async () => ({ checked: A, problems: [], panes: [], isoPanes: [`${A}/1/proposed`] }) };
    const r = await headlessMain("check", [A], root, d);
    expect(r.code).toBe(0);
    const file = recordOf(root);
    expect(fs.lstatSync(file).isFile()).toBe(true);
    const mockDir = path.join(root, `openspec/changes/foo/mockups/${A}`);
    expect(JSON.parse(fs.readFileSync(file, "utf8"))).toMatchObject({ pass: true, hash: hashMockDir(mockDir).hash });
    expect(fs.readdirSync(mockDir)).toEqual(["mock.tsx"]);
  });

  it("two roots sharing one symlinked node_modules keep separate records; tearing one down leaves the other (E4)", () => {
    const shared = path.join(root, "shared/node_modules");
    fs.mkdirSync(shared, { recursive: true });
    const mkRoot = (name: string, body: string) => {
      const r = path.join(root, name);
      mkIn(r, `mockups/${A}/mock.tsx`, body);
      fs.symlinkSync(shared, path.join(r, "node_modules"), "dir");
      return r;
    };
    const rootA = mkRoot("rootA", "// a\n");
    const rootB = mkRoot("rootB", "// b\n");
    writeLoadRecord(rootA, A, mockDirOf(rootA), passing);
    writeLoadRecord(rootB, A, mockDirOf(rootB), passing);
    expect(cacheDirOf(rootA)).not.toBe(cacheDirOf(rootB));
    expect(loadRecordProblem(rootA, A, mockDirOf(rootA))).toBeNull();
    expect(loadRecordProblem(rootB, A, mockDirOf(rootB))).toBeNull();
    rmFixtureRoot(rootA);
    expect(fs.existsSync(cacheDirOf(rootA))).toBe(false);
    expect(loadRecordProblem(rootB, A, mockDirOf(rootB))).toBeNull();
    rmFixtureRoot(rootB);
  });

  it("a mock dir that vanishes after discovery yields a problem string, not an exception", () => {
    mk(`mockups/${A}/mock.tsx`);
    const dir = mockDirOf(root);
    writeLoadRecord(root, A, dir, passing);
    fs.rmSync(dir, { recursive: true });
    expect(loadRecordProblem(root, A, dir)).toBe("mock dir is unreadable");
  });

  it("a bare project without node_modules/ gets the record created on demand (E5)", () => {
    mk(`mockups/${A}/mock.tsx`);
    expect(fs.existsSync(path.join(root, "node_modules"))).toBe(false);
    writeLoadRecord(root, A, mockDirOf(root), passing);
    expect(fs.lstatSync(path.join(root, "node_modules/.vite-mock-site", path.basename(cacheDirOf(root)), "load", `${A}.json`)).isFile()).toBe(true);
    expect(loadRecordProblem(root, A, mockDirOf(root))).toBeNull();
  });
});

describe("invalid mock ids (X1)", () => {
  it("loadRecordPath and writeLoadRecord throw and write nothing; loadRecordProblem returns a problem without throwing", () => {
    mk(`mockups/${A}/mock.tsx`);
    for (const bad of ["../escape", `${A}/nested`, "not-a-date-slug"]) {
      expect(() => loadRecordPath(root, bad), bad).toThrow(/invalid mock id/);
      expect(() => writeLoadRecord(root, bad, mockDirOf(root), passing), bad).toThrow(/invalid mock id/);
      expect(typeof loadRecordProblem(root, bad, mockDirOf(root)), bad).toBe("string");
    }
    expect(fs.existsSync(path.join(root, "node_modules"))).toBe(false);
    expect(fs.existsSync(path.join(path.dirname(cacheDirOf(root)), "escape.json"))).toBe(false);
  });
});

/** The four cache segments a record path can be replaced by a symlink at: [label, path under root]. */
const segments = (r: string): [string, string][] => {
  const gen = path.join(r, "node_modules/.vite-mock-site");
  const rid = cacheDirOf(r);
  return [[".vite-mock-site", gen], ["<rootId>", rid], ["load", path.join(rid, "load")], ["<id>.json", recordOf(r)]];
};
/** Build a valid passing record, then replace the `i`-th segment by a symlink to an external copy of it. Returns the external target. */
const symlinkSegment = (r: string, i: number): string => {
  mk(`mockups/${A}/mock.tsx`);
  writeLoadRecord(r, A, mockDirOf(r), passing);
  const [, seg] = segments(r)[i];
  const target = path.join(r, `external-${i}${i === 3 ? ".json" : ""}`);
  fs.renameSync(seg, target);
  fs.symlinkSync(target, seg);
  return target;
};
const snapshot = (p: string): string => (fs.statSync(p).isDirectory() ? JSON.stringify(fs.readdirSync(p, { recursive: true })) : fs.readFileSync(p, "utf8"));

describe("symlinked cache segments (X2, X3)", () => {
  it.each([0, 1, 2, 3])("writeLoadRecord refuses a symlink at segment %i and leaves the external target untouched (X2)", (i) => {
    const target = symlinkSegment(root, i);
    const before = snapshot(target);
    expect(() => writeLoadRecord(root, A, mockDirOf(root), { ...passing, pass: false })).toThrow(/symlink/);
    expect(snapshot(target)).toBe(before);
  });
  it.each([0, 1, 2, 3])("mock-decide accept refuses a symlink at segment %i naming mock-check, writes no decision (X3)", (i) => {
    const target = symlinkSegment(root, i);
    const before = snapshot(target);
    const r = decideRun(["accept", A], root);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`mock-check ${A}`);
    expect(r.out.split("\n")).toHaveLength(1);
    expect(fs.existsSync(path.join(root, `mockups/${A}/decision.json`))).toBe(false);
    expect(snapshot(target)).toBe(before);
  });
});

describe("accept gate on the cached record (E2, E3, X4, X5)", () => {
  const refused = () => {
    const r = decideRun(["accept", A], root);
    expect(r.code).toBe(1);
    expect(r.out).toContain(`mock-check ${A}`);
    expect(r.out.split("\n")).toHaveLength(1);
    expect(fs.existsSync(path.join(root, "openspec/changes/foo/mockups", A, "decision.json"))).toBe(false);
    expect(fs.existsSync(path.join(root, "mockups", A, "decision.json"))).toBe(false);
  };
  it("a mock moved to openspec/changes/<c>/mockups within the checkout keeps its record; accept writes decision.json (E2)", () => {
    mk(`mockups/${A}/mock.tsx`);
    writeLoadRecord(root, A, mockDirOf(root), passing);
    const dest = path.join(root, "openspec/changes/foo/mockups", A);
    expect(moveMockDir(mockDirOf(root), path.join(root, "openspec/changes/foo"))).toEqual({ ok: true, dest });
    expect(decideRun(["accept", A], root)).toEqual({ code: 0, out: `accepted ${A}` });
    expect(JSON.parse(fs.readFileSync(path.join(dest, "decision.json"), "utf8")).status).toBe("accepted");
  });
  it("editing a data file named load.json in the mock dir makes the record stale (E3)", () => {
    mk(`mockups/${A}/mock.tsx`);
    mk(`mockups/${A}/load.json`, '{"rows":1}');
    writeLoadRecord(root, A, mockDirOf(root), passing);
    mk(`mockups/${A}/load.json`, '{"rows":2}');
    refused();
  });
  it.each([".vite-mock-site", "<rootId>", "load"])("a regular file in place of %s refuses cleanly, no ENOTDIR crash (X4)", (label) => {
    mk(`mockups/${A}/mock.tsx`);
    const seg = segments(root).find(([l]) => l === label)![1];
    fs.mkdirSync(path.dirname(seg), { recursive: true });
    fs.writeFileSync(seg, "not a dir");
    refused();
  });
  it("a passing legacy <mockDir>/load.json is ignored (X5)", () => {
    mk(`mockups/${A}/mock.tsx`);
    mk(`mockups/${A}/load.json`, JSON.stringify({ pass: true, hash: "x" }));
    refused();
  });
});
