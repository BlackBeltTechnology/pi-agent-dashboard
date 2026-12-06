// Per-scope outcomes of `context_search` (test-plan #E39, K7): stub docs and lessons providers return each of
// `ok`, `stale`, `building`, `timeout`, `cancelled` and `failed` in each of its four sources; only `ok`/`stale`
// give hits; every other outcome prints its scope-tagged status line; `web` is `empty` (no line); a missing git
// provider is `unavailable`; `details.outcomes` names every requested scope; nothing throws.
// Exemplar: packages/kb-extension/src/__tests__/query-worker-tools.test.ts (outcome lines).
// See change: context-manager-kernel (task 9.9a).
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { BUILDING_LINE, CANCELLED_LINE, STALE_LINE } from "../scopes.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { resetScopeStubs, scopeStubs } from "./helpers/scope-stubs.js";
import { bootStub, detailsOf, hit, search, textOf } from "./helpers/tool-rig.js";

vi.mock("../scopes.js", async (orig) => (await import("./helpers/scope-stubs.js")).mockScopes(await orig()));

const rig = useLessonsRig();
beforeEach(() => {
  resetScopeStubs();
  docs = () => ok;
  gitText = undefined;
});
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const TIMEOUT_LINE = "kb: query timed out after 60s — index may be oversized; try a narrower query";
const WORKER_DISABLED = "kb: retrieval unavailable (query worker disabled)";
const WORKER_CRASHED = "kb: retrieval failed (query worker crashed)";
const GIT_UNAVAILABLE = "(git scope unavailable: not a git repository)";
const DOCS_BOOM = "kb: retrieval failed (docs provider error: boom)";
/** The closed set of `failed` lines (K7): no other `failed` text occurs. */
const FAILED_LINES = [/^kb: retrieval unavailable \(query worker [^)]+\)$/, /^kb: retrieval failed \(query worker crashed\)$/, /^\(git scope unavailable: [^)]+\)$/, /^kb: retrieval failed \((docs|lessons|git) provider error: .+\)$/];

const docsHit = hit("docs", "d.md");
const ok = { outcome: "ok", hits: [docsHit] };
type Out = { outcome: string; hits?: unknown[]; status?: string };
let docs: () => Out | Promise<Out> = () => ok;
let gitText: { outcome: string; text: string } | undefined;
const boot = () =>
  bootStub(rig, () => ({
    docsSearch: async () => docs(),
    ...(gitText ? { gitSearch: async () => ({ ...gitText, details: { untrusted: true, hits: 0 } }) } : {}),
  }));

const lines = (text: string): string[] => text.split("\n");

describe("E39: per-scope outcomes", () => {
  // scope lessons carries the outcome under test; docs is ok
  const cases: [string, Out, string | undefined][] = [
    ["ok", { outcome: "ok", hits: [hit("lessons", "l.md")] }, undefined],
    ["stale", { outcome: "stale", hits: [hit("lessons", "l.md")], status: STALE_LINE }, STALE_LINE],
    ["building", { outcome: "building", hits: [], status: BUILDING_LINE }, BUILDING_LINE],
    ["timeout", { outcome: "timeout", hits: [], status: TIMEOUT_LINE }, TIMEOUT_LINE],
    ["cancelled", { outcome: "cancelled", hits: [], status: CANCELLED_LINE }, CANCELLED_LINE],
    ["failed (worker disabled)", { outcome: "failed", hits: [], status: WORKER_DISABLED }, WORKER_DISABLED],
    ["failed (worker crashed twice)", { outcome: "failed", hits: [], status: WORKER_CRASHED }, WORKER_CRASHED],
  ];

  it.each(cases)("lessons %s: hits only for ok/stale; the tagged status line otherwise (condensed and json)", async (name, out, line) => {
    scopeStubs.lessons = () => out;
    const fake = await boot();
    const contributes = out.outcome === "ok" || out.outcome === "stale";
    const c = await search(fake, { query: "q", scope: ["docs", "lessons"] });
    const text = textOf(c);
    expect(detailsOf(c).outcomes).toEqual({ docs: "ok", lessons: out.outcome });
    expect(text.includes("l.md")).toBe(contributes);
    expect(text.includes("d.md")).toBe(true);
    if (line) expect(lines(text)[0]).toBe(`[lessons] ${line}`);
    else expect(text).not.toMatch(/^\[lessons\] [^\d]/m);

    const j = await search(fake, { query: "q", scope: ["docs", "lessons"], format: "json" });
    const jl = lines(textOf(j));
    const array = JSON.parse(jl[jl.length - 1]) as { scope: string; path: string }[];
    expect(array.some((h) => h.scope === "lessons")).toBe(contributes);
    if (line) expect(jl[0]).toBe(`[lessons] ${line}`);
    expect(jl.slice(0, -1).filter((l) => !l.startsWith("[lessons] "))).toEqual([]); // status lines only, then the array
  });

  it("each `failed` source prints exactly its line after its scope tag; no other failed text occurs", async () => {
    const printed: string[] = [];
    const run = async (scopes: string[]) => {
      const c = await search(await boot(), { query: "q", scope: scopes });
      expect(detailsOf(c).outcomes).toMatchObject(Object.fromEntries(scopes.map((s) => [s, expect.any(String)])));
      return c;
    };

    // (1) worker disabled on docs
    docs = () => ({ outcome: "failed", hits: [], status: WORKER_DISABLED });
    scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "l.md")] });
    let c = await run(["docs", "lessons"]);
    expect(detailsOf(c).outcomes).toMatchObject({ docs: "failed", lessons: "ok" });
    expect(lines(textOf(c))[0]).toBe(`[docs] ${WORKER_DISABLED}`);
    printed.push(lines(textOf(c))[0].replace(/^\[docs\] /, ""));

    // (2) the request crashed the worker twice (lessons)
    docs = () => ok;
    scopeStubs.lessons = () => ({ outcome: "failed", hits: [], status: WORKER_CRASHED });
    c = await run(["docs", "lessons"]);
    expect(lines(textOf(c))[0]).toBe(`[lessons] ${WORKER_CRASHED}`);
    printed.push(WORKER_CRASHED);

    // (3) a git provider returning `(git scope unavailable: …)`
    gitText = { outcome: "failed", text: GIT_UNAVAILABLE };
    scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "l.md")] });
    c = await run(["docs", "git"]);
    expect(detailsOf(c).outcomes).toEqual({ docs: "ok", git: "failed" });
    expect(lines(textOf(c))[0]).toBe(`[git] ${GIT_UNAVAILABLE}`);
    printed.push(GIT_UNAVAILABLE);

    // (4) a provider that throws Error("boom"): docs (the kb-extension provider contract is never-throw, so the kernel catches it)
    docs = () => {
      throw new Error("boom");
    };
    c = await run(["docs", "lessons"]);
    expect(detailsOf(c).outcomes).toMatchObject({ docs: "failed" });
    expect(lines(textOf(c))[0]).toBe(`[docs] ${DOCS_BOOM}`);
    printed.push(DOCS_BOOM);
    // ... a lessons stub that throws, a git provider that throws
    docs = () => ok;
    scopeStubs.lessons = () => {
      throw new Error("boom");
    };
    c = await run(["docs", "lessons"]);
    expect(lines(textOf(c))[0]).toBe("[lessons] kb: retrieval failed (lessons provider error: boom)");
    printed.push(lines(textOf(c))[0].replace(/^\[lessons\] /, ""));
    scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "l.md")] });
    const throwing = await bootStub(rig, () => ({
      docsSearch: async () => ok,
      gitSearch: async () => {
        throw new Error("boom");
      },
    }));
    c = await search(throwing, { query: "q", scope: ["docs", "git"] });
    expect(lines(textOf(c))[0]).toBe("[git] kb: retrieval failed (git provider error: boom)");
    printed.push(lines(textOf(c))[0].replace(/^\[git\] /, ""));

    for (const p of printed) expect(FAILED_LINES.some((re) => re.test(p)), p).toBe(true);
  });

  it("json: a failed scope's tagged line comes first, the array is the final line", async () => {
    docs = () => ({ outcome: "failed", hits: [], status: WORKER_DISABLED });
    scopeStubs.lessons = () => ({ outcome: "ok", hits: [hit("lessons", "l.md")] });
    const j = textOf(await search(await boot(), { query: "q", scope: ["docs", "lessons"], format: "json" })).split("\n");
    expect(j[0]).toBe(`[docs] ${WORKER_DISABLED}`);
    expect(JSON.parse(j[j.length - 1]).map((h: { scope: string }) => h.scope)).toEqual(["lessons"]);
  });

  it("`web` is `empty` (no line); a missing git provider is `unavailable` with `[git] (git unavailable)`; every requested scope is in details.outcomes", async () => {
    docs = () => ok;
    const fake = await boot();
    const web = await search(fake, { query: "q", scope: ["docs", "web"] });
    expect(detailsOf(web).outcomes).toEqual({ docs: "ok", web: "empty" });
    expect(textOf(web)).not.toContain("[web]");
    expect(textOf(web)).toContain("d.md");

    const git = await search(fake, { query: "q", scope: ["docs", "git"] });
    expect(lines(textOf(git))[0]).toBe("[git] (git unavailable)");
    expect(textOf(git)).toContain("d.md");
    expect(detailsOf(git).outcomes).toEqual({ docs: "ok", git: "unavailable" });

    const sessions = await search(fake, { query: "q", scope: ["sessions", "web", "docs"] });
    expect(Object.keys(detailsOf(sessions).outcomes)).toEqual(["sessions", "web", "docs"]);
  });

  it("nothing throws: a rejecting docs provider is a `failed` scope, not an exception", async () => {
    docs = () => Promise.reject(new Error("boom"));
    const fake = await boot();
    await expect(search(fake, { query: "q", scope: ["docs"] })).resolves.toBeDefined();
  });
});
