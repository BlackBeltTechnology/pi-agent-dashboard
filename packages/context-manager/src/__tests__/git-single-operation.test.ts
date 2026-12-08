// A single-scope `git` call with a positive floor is ONE provider operation (review round 2, B4 + B6): the hits the
// floor judges and the text the tool returns come from the same `gitSearch` invocation, so a provider whose page
// changes on every invocation cannot make the returned list differ from the accepted one; the provider's probe budget
// is spent once. The computed observability keys (per-scope counts, floor outcome, latency) ride beside the provider's.
// See change: context-manager-kernel (tasks 9.9, 10.4, 11.2).
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getRegistry, REGISTRY_KEY } from "../registry.js";
import { bootGit, gitProject } from "./helpers/git-rig.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { detailsOf, kbCall, search, textOf } from "./helpers/tool-rig.js";

vi.setConfig({ testTimeout: 30_000 });

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

function writeFloor(value: number): void {
  mkdirSync(join(rig.root, ".pi", "dashboard"), { recursive: true });
  writeFileSync(join(rig.root, ".pi", "dashboard", "context_manager.json"), JSON.stringify({ retrieval: { floor: { git: { value } } } }));
}

type GitSearch = (args: { format?: string }, c: unknown) => Promise<{ outcome: string; text: string; details: Record<string, unknown> }>;
const providerOf = (fake: { ctx: { sessionManager: object } }): Record<string, GitSearch> => getRegistry()?.slots.get(fake.ctx.sessionManager)?.providers["kb-extension"] as never;

const hit = (n: number) => ({ root: "git", path: `pr/${n}`, headingPath: `pr/${n} > pr #${n} page ${n}`, snippet: `snippet ${n}`, score: -5, chunkId: n });

describe("B4/B6: one provider operation per single git call", () => {
  it("a passing floor asks the provider once and returns the page it judged (the provider's page changes on every invocation)", async () => {
    gitProject(rig);
    writeFloor(1e-9);
    const fake = await bootGit(rig);
    const provider = providerOf(fake);
    let calls = 0;
    const gitSearch = vi.spyOn(provider, "gitSearch").mockImplementation(async (args) => {
      const n = ++calls;
      const hits = [hit(n)];
      const details = { untrusted: true, hits: 1, commits: "ready", forge: "ready" };
      return { outcome: "ok", text: args.format === "json" ? JSON.stringify(hits) : `${n}  [git] pr/${n}  ::  pr #${n} page ${n}\n   snippet ${n}\n(git: commits ready · forge ready)\n(data)`, details };
    });
    const r = await search(fake, { query: "token", scope: "git" });
    expect(gitSearch).toHaveBeenCalledTimes(1);
    expect(textOf(r)).toContain("pr #1 page 1");
    expect(textOf(r)).not.toContain("page 2");
    expect(detailsOf(r)).toMatchObject({ hits: 1, commits: "ready", forge: "ready" });
  });

  it("a floor-off condensed call and a json call ask the provider once each", async () => {
    gitProject(rig);
    const fake = await bootGit(rig);
    const gitSearch = vi.spyOn(providerOf(fake), "gitSearch");
    await search(fake, { query: "token", scope: "git" });
    expect(gitSearch).toHaveBeenCalledTimes(1);
    writeFloor(1e-9);
    await search(fake, { query: "token", scope: "git", format: "json" });
    expect(gitSearch).toHaveBeenCalledTimes(2);
  });

  it("with the real provider a positive passing floor is one provider invocation and kb_search's bytes", async () => {
    gitProject(rig);
    writeFloor(1e-9);
    const fake = await bootGit(rig);
    const gitSearch = vi.spyOn(providerOf(fake), "gitSearch");
    const args = { query: "token", scope: "git", kind: "pr" };
    const ctx = await search(fake, args);
    expect(gitSearch).toHaveBeenCalledTimes(1);
    expect(textOf(ctx)).toBe(textOf(await kbCall(fake, "kb_search", args)));
    const none = await search(fake, { query: "zzzznomatch", scope: "git" });
    expect(textOf(none)).toBe(textOf(await kbCall(fake, "kb_search", { query: "zzzznomatch", scope: "git" })));
    expect(textOf(none)).toContain("(no git results)");
  });

  it("a single git call carries the computed telemetry beside the provider's details", async () => {
    gitProject(rig);
    writeFloor(1e-9);
    const fake = await bootGit(rig);
    const d = detailsOf(await search(fake, { query: "token", scope: "git", kind: "pr" }));
    expect(d).toMatchObject({ untrusted: true, outcomes: { git: "ok" }, scopes: { git: { outcome: "ok", floor: "passed" } } });
    expect(typeof d.latencyMs).toBe("number");
    expect(typeof (d.scopes as Record<string, { latencyMs: unknown }>).git.latencyMs).toBe("number");
  });
});
