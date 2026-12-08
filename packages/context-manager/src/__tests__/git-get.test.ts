// Git `context_get` is `kb_get`'s code path (test-plan #E37, K10; task 13.6): over the same indexed snapshot both tools answer
// equally; on a cold index both start the forge sync; a refresh held in the background is awaited asynchronously and an abort
// returns the cancelled line at once, with no comments request behind it; an aborted comments request finishes in the
// background and is cached; `context_get`'s probes carry floor(git.searchWaitMs / 4), `kb_get`'s none; a missing provider is
// `(git unavailable)`, a throwing one `kb: retrieval failed (git provider error: …)`.
// Exemplars: packages/kb-extension/src/__tests__/git-scope-tool.test.ts, packages/kb/src/__tests__/git-scope-worker.test.ts,
// packages/kb-extension/src/__tests__/git-provider-worker.test.ts. See change: context-manager-kernel (tasks 9.9e, 13.6).
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import type { ForgeAdapter, ForgeItem } from "@blackbelt-technology/pi-dashboard-kb";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getRegistry, REGISTRY_KEY } from "../registry.js";
import { CANCELLED_LINE } from "../scopes.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakePi } from "./helpers/fake-pi.js";
import { gitProject } from "./helpers/git-rig.js";
import { kbFake } from "./helpers/kb-rig.js";
import { type LessonsRig, useLessonsRig } from "./helpers/lessons-rig.js";
import { detailsOf, get, kbCall, search, textOf } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
const fakes: FakePi[] = [];
const gates: Gate[] = [];
afterEach(async () => {
  for (const g of gates.splice(0)) g.open(); // drain what a test left held
  for (const f of fakes.splice(0)) await f.emit("session_shutdown");
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Gate {
  wait(): Promise<void>;
  open(): void;
  close(): void;
}
/** A gate a request awaits while it is closed. */
function gate(initiallyOpen: boolean): Gate {
  let release: () => void = () => {};
  let held: Promise<void> | null = null;
  const g: Gate = {
    wait: () => held ?? Promise.resolve(),
    open: () => {
      held = null;
      release();
    },
    close: () => {
      if (held !== null) return;
      held = new Promise<void>((r) => (release = r));
    },
  };
  if (!initiallyOpen) g.close();
  gates.push(g);
  return g;
}

const prItem: ForgeItem = { kind: "pr", number: 12, title: "token handling pr", body: "", state: "open", author: "alice", labels: [], createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-01T00:00:12Z" };

/** A forge serving PR 12 that counts its requests at their start; its list and comments requests wait on their own gates. */
function gatedForge(): { adapter: ForgeAdapter; calls: { list: number; comments: number }; list: Gate; comments: Gate } {
  const calls = { list: 0, comments: 0 };
  const list = gate(true);
  const comments = gate(true);
  const adapter: ForgeAdapter = {
    id: "github",
    endpoints: ["issues"],
    sharedNumberSpace: true,
    async list(_ep, a) {
      calls.list++;
      await list.wait();
      const rows = [prItem].filter((i) => Date.parse(i.updatedAt) >= Date.parse(a.since));
      return { status: "ok", items: rows, full: false, etag: null, rate: null };
    },
    async comments() {
      calls.comments++;
      await comments.wait();
      return { status: "ok", comments: [{ author: "bob", createdAt: "2026-09-02T00:00:00Z", body: `comment ${calls.comments}` }], etag: null, rate: null };
    },
  };
  return { adapter, calls, list, comments };
}

const GIT_ENV = { GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
type Probe = { args: string[]; timeoutMs?: number };
let copies = 0;
/** One copy of the fixture: kernel + the real kb-extension on `<root>`, its git store in its own directory, its forge and clock fixed. */
async function boot(r: LessonsRig, o: { forge?: ForgeAdapter; now?: () => number; probes?: Probe[] } = {}): Promise<FakePi> {
  const probes = o.probes;
  const gitScope = {
    log: () => {},
    baseDir: join(r.home, `git-copy-${copies++}`),
    gitConfig: { searchWaitMs: 2000 },
    ...(o.forge ? { adapterFor: () => o.forge as ForgeAdapter } : {}),
    ...(o.now ? { now: o.now } : {}),
    ...(probes ? { git: (args: string[], cwd: string, opts?: { timeoutMs?: number }) => (probes.push({ args, timeoutMs: opts?.timeoutMs }), execFileSync("git", args, { cwd, encoding: "utf8", env: { ...process.env, ...GIT_ENV } })) } : {}),
  };
  const fake = createFakePi({ cwd: r.root, extensions: [kernelExtension(r.loadDir), kbFake({ gitScope })] });
  await fake.start();
  fakes.push(fake);
  return fake;
}

type Providers = Record<string, (...args: any[]) => Promise<any>>;
const providersOf = (fake: FakePi): Providers => getRegistry()?.slots.get(fake.ctx.sessionManager)?.providers["kb-extension"] as Providers;
/** Wraps the bound `gitGet` so a test can await every provider call, also those the tool abandoned on abort. */
function recordGitGet(fake: FakePi): { calls: Promise<unknown>[]; drained: () => Promise<void> } {
  const providers = providersOf(fake);
  const real = providers.gitGet;
  const calls: Promise<unknown>[] = [];
  providers.gitGet = (...args: unknown[]) => {
    const p = real(...args);
    calls.push(p);
    return p;
  };
  return { calls, drained: async () => void (await Promise.allSettled(calls)) };
}

/** Indexes PR 12 (a git search syncs it) and leaves its comments uncached. */
const indexPr = (fake: FakePi) => search(fake, { query: "token", scope: "git", kind: "pr" });

describe("E37: git context_get and the missing provider", () => {
  it("(a) over the same indexed snapshot with its comments, context_get {scope:git, ref:pr/12, section, neighbors} equals kb_get {scope:git, path:pr/12}: text and details, untrusted, no outcome field", async () => {
    gitProject(rig);
    const forge = gatedForge();
    const fake = await boot(rig, { forge: forge.adapter });
    await indexPr(fake);
    expect(textOf(await kbCall(fake, "kb_get", { scope: "git", path: "pr/12" }))).toContain("comment 1"); // the comments are cached
    const before = { ...forge.calls };

    const ctx = await get(fake, { scope: "git", ref: "pr/12", section: "x", neighbors: 1 });
    const kb = await kbCall(fake, "kb_get", { scope: "git", path: "pr/12" });
    expect(textOf(kb)).toContain("token handling pr");
    expect(textOf(ctx)).toBe(textOf(kb));
    expect(detailsOf(ctx)).toEqual(detailsOf(kb));
    expect(detailsOf(ctx).untrusted).toBe(true);
    expect(detailsOf(ctx)).not.toHaveProperty("outcome");
    expect(forge.calls).toEqual(before); // nothing was due: neither call asked the forge
  });

  it("(b) on a cold index with a due forge sync, context_get starts the sync exactly as kb_get does, on its own copy: one sync start each, equal text and details", async () => {
    gitProject(rig);
    const forgeCtx = gatedForge();
    const forgeKb = gatedForge();
    const copyCtx = await boot(rig, { forge: forgeCtx.adapter }); // nothing was searched: the git index does not hold pr/12
    const copyKb = await boot(rig, { forge: forgeKb.adapter });

    const ctx = await get(copyCtx, { scope: "git", ref: "pr/12", section: "x", neighbors: 1 });
    const kb = await kbCall(copyKb, "kb_get", { scope: "git", path: "pr/12" });
    expect(forgeCtx.calls.list).toBe(1);
    expect(forgeKb.calls.list).toBe(1);
    expect(textOf(kb)).toContain("token handling pr");
    expect(textOf(kb)).toContain("comment 1");
    expect(textOf(ctx)).toBe(textOf(kb));
    expect(detailsOf(ctx)).toEqual(detailsOf(kb));
    expect(detailsOf(ctx).untrusted).toBe(true);
    expect(detailsOf(ctx)).not.toHaveProperty("outcome");
  });

  it("(c) a refresh held in the background: context_get waits asynchronously (timers fire), an abort answers the cancelled line at once and no comments request follows; its probes carry 500 ms, kb_get's none", async () => {
    gitProject(rig);
    let clock = Date.now();
    const forgeCtx = gatedForge();
    const probesCtx: Probe[] = [];
    const copyCtx = await boot(rig, { forge: forgeCtx.adapter, now: () => clock, probes: probesCtx });
    await indexPr(copyCtx); // PR 12 is indexed, its comments are not
    clock += 3_600_000; // the forge data is now due a refresh …
    forgeCtx.list.close(); // … whose background work is held
    const provider = recordGitGet(copyCtx);
    probesCtx.length = 0;

    const ac = new AbortController();
    const pending = get(copyCtx, { scope: "git", ref: "pr/12" }, ac.signal);
    let settled = false;
    void pending.then(() => (settled = true));
    let fired = false;
    setTimeout(() => (fired = true), 50); // a timer started during the wait
    await sleep(300);
    expect(fired).toBe(true);
    expect(settled).toBe(false); // the call is still waiting for the held refresh
    ac.abort();
    const r = await pending;
    expect(textOf(r)).toBe(CANCELLED_LINE);
    expect(detailsOf(r)).toMatchObject({ found: false, aborted: true });
    expect(forgeCtx.calls.list).toBe(2); // the held refresh round: the sync PR 12 first, then this one — still open
    forgeCtx.list.open();
    await provider.drained();
    expect(provider.calls).toHaveLength(1);
    expect(forgeCtx.calls.comments).toBe(0); // no comments request for the aborted call, even after the provider call drained
    expect(probesCtx.length).toBeGreaterThan(0);
    expect(probesCtx.every((p) => p.timeoutMs === 500)).toBe(true);

    // kb_get on its own copy, the gate open: it refreshes, fetches the comments, and its probes carry no cap
    const forgeKb = gatedForge();
    const probesKb: Probe[] = [];
    let clockKb = Date.now();
    const copyKb = await boot(rig, { forge: forgeKb.adapter, now: () => clockKb, probes: probesKb });
    await indexPr(copyKb);
    clockKb += 3_600_000;
    probesKb.length = 0;
    const kb = await kbCall(copyKb, "kb_get", { scope: "git", path: "pr/12" });
    expect(textOf(kb)).toContain("comment 1");
    expect(probesKb.length).toBeGreaterThan(0);
    expect(probesKb.every((p) => p.timeoutMs === undefined)).toBe(true);
  });

  it("review r7 B2: git fetch ignores `neighbors` on cancellation too: pre-abort and in-flight abort answer {found:false, aborted:true}", async () => {
    gitProject(rig);
    const forge = gatedForge();
    const fake = await boot(rig, { forge: forge.adapter });
    await indexPr(fake); // PR 12 is indexed with uncached comments

    const pre = new AbortController();
    pre.abort();
    const r0 = await get(fake, { scope: "git", ref: "pr/12", neighbors: 1 }, pre.signal);
    expect(textOf(r0)).toBe(CANCELLED_LINE);
    expect(detailsOf(r0)).toEqual({ found: false, aborted: true });

    forge.comments.close();
    const provider = recordGitGet(fake);
    const ac = new AbortController();
    const pending = get(fake, { scope: "git", ref: "pr/12", neighbors: 1 }, ac.signal);
    await vi.waitFor(() => expect(forge.calls.comments).toBe(1)); // in flight, held
    ac.abort();
    const r = await pending;
    expect(textOf(r)).toBe(CANCELLED_LINE);
    expect(detailsOf(r)).toEqual({ found: false, aborted: true });
    forge.comments.open();
    await provider.drained();
  });

  it("(d) a comments request held by a gate: an abort answers the cancelled line while the gate is closed; the request still ends in the background and the next context_get renders the cached comments", async () => {
    gitProject(rig);
    const forge = gatedForge();
    const fake = await boot(rig, { forge: forge.adapter });
    await indexPr(fake); // PR 12 is indexed with uncached comments
    forge.comments.close();
    const provider = recordGitGet(fake);

    const ac = new AbortController();
    const pending = get(fake, { scope: "git", ref: "pr/12" }, ac.signal);
    await vi.waitFor(() => expect(forge.calls.comments).toBe(1)); // the comments request is in flight, held
    ac.abort();
    const r = await pending;
    expect(textOf(r)).toBe(CANCELLED_LINE);
    expect(detailsOf(r)).toMatchObject({ found: false, aborted: true });

    forge.comments.open();
    await provider.drained(); // the abandoned provider call ends: the git_comments row is written
    const next = await get(fake, { scope: "git", ref: "pr/12" });
    expect(textOf(next)).toContain("comment 1");
    expect(forge.calls.comments).toBe(1); // served from the row, no second request
  });

  it("(e) without a git provider: context_get is (git unavailable) with found false, context_search records outcome unavailable for git, no error", async () => {
    gitProject(rig);
    const fake = await boot(rig);
    delete providersOf(fake).gitSearch;
    delete providersOf(fake).gitGet;
    const g = await get(fake, { scope: "git", ref: "pr/12" });
    expect(textOf(g)).toBe("(git unavailable)");
    expect(detailsOf(g).found).toBe(false);
    const s = await search(fake, { query: "token", scope: "git" });
    expect(textOf(s)).toBe("(git unavailable)");
    expect(detailsOf(s)).toMatchObject({ outcomes: { git: "unavailable" } });
  });

  it("(f) a provider whose gitGet throws: `kb: retrieval failed (git provider error: <message>)`, nothing thrown", async () => {
    gitProject(rig);
    const fake = await boot(rig);
    providersOf(fake).gitGet = async () => {
      throw new Error("boom");
    };
    const r = await get(fake, { scope: "git", ref: "pr/12" });
    expect(textOf(r)).toBe("kb: retrieval failed (git provider error: boom)");
    expect(detailsOf(r)).toMatchObject({ found: false, failed: true });
  });
});
