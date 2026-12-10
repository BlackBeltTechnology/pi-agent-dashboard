// `skill_search` execute seam (test-plan #E25, #E26, #E28, #E31, #E32, #E33, #X1): the catalogue is read at
// call time from the bound `systemPromptOptions`, results are bounded, and nothing throws.
// See change: add-context-manager-skill-search (design D2, D8; tasks 5.3-5.9).
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SkillEntry } from "../skills/section.js";
import { type PromptOptionsLike, startSession } from "../skills/session.js";
import { LOAD_MAX_BYTES, LOAD_MAX_LINES, skillSearchDefinition } from "../skills/tool.js";

let dir: string;
let home: string;
let prevHome: string | undefined;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "cm-tool-"));
  home = mkdtempSync(join(tmpdir(), "cm-tool-home-"));
  prevHome = process.env.HOME;
  process.env.HOME = home;
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  if (prevHome === undefined) delete process.env.HOME;
  else process.env.HOME = prevHome;
  rmSync(dir, { recursive: true, force: true });
  rmSync(home, { recursive: true, force: true });
});

const entry = (name: string, description: string, body = ""): SkillEntry => {
  const filePath = join(dir, `${name}.md`);
  writeFileSync(filePath, `---\nname: ${name}\n---\n${body}`);
  return { name, description, filePath };
};

/** A bound session whose latest run's options hold `skills`; returns the options object and a caller. */
function bind(skills: SkillEntry[]) {
  const sm = {};
  const session = startSession(sm, dir);
  const options: PromptOptionsLike = { skills };
  session.options = options;
  const tool = skillSearchDefinition();
  const call = (params: Record<string, unknown>) => tool.execute("id", params, undefined, undefined, { sessionManager: sm });
  const text = (params: Record<string, unknown>): string => call(params).content[0]?.text ?? "";
  return { options, call, text };
}

const matching = (n: number): SkillEntry[] => Array.from({ length: n }, (_, i) => entry(`deploy-${i}`, "deploy the service"));

describe("skill_search", () => {
  it("returns only the catalogue's skills and reports its size (E25)", () => {
    const t = bind([entry("ship-it", "ship a release")]);
    const out = t.call({ query: "release" });
    expect(out.details.names).toEqual(["ship-it"]);
    expect(out.content[0]?.text).toContain("catalogue: 1 skills");
  });

  it("reads the catalogue at call time from the bound options object (E26)", () => {
    const t = bind([entry("release-cut", "cut a release"), entry("other", "something else")]);
    expect(t.call({ query: "release cut" }).details.names).toEqual(["release-cut"]);
    t.options.skills = [entry("other", "something else")]; // a later handler reassigns the array
    const out = t.call({ query: "release cut" });
    expect(out.details.names).toBeUndefined();
    expect(out.content[0]?.text).toContain("catalogue: 1 skills");
  });

  it("excludes disable-model-invocation skills", () => {
    const hidden = { ...entry("secret", "release secret"), disableModelInvocation: true };
    const t = bind([hidden, entry("open", "release open")]);
    expect(t.call({ query: "release" }).details.names).toEqual(["open"]);
  });

  it.each([
    [undefined, 5],
    [0, 1],
    [1, 1],
    [15, 15],
    [16, 15],
    [100, 15],
  ])("limit %s returns %s of 40 matching hits (E28)", (limit, hits) => {
    const t = bind(matching(40));
    expect((t.call({ query: "deploy", ...(limit === undefined ? {} : { limit }) }).details.names as string[]).length).toBe(hits);
  });

  it.each(["zzqx", "", "   ", "$(rm -rf)", "q".repeat(10_000)])("no match for %j is one line with the query echo and 40 (E31)", (query) => {
    const t = bind(matching(40).map((s) => ({ ...s, description: "alpha beta" })));
    const text = t.text({ query });
    expect(text.split("\n")).toHaveLength(1);
    expect(text).toContain("catalogue: 40 skills");
    expect(text).toContain(JSON.stringify(query.slice(0, 200)).slice(0, -1));
  });

  it("load appends the top hit's whole SKILL.md after the hit list (E32)", () => {
    const body = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const t = bind([entry("release-cut", "cut a release", body), entry("other", "x")]);
    const text = t.text({ query: "release", load: true });
    expect(text.indexOf("1. release-cut")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("line 0")).toBeGreaterThan(text.indexOf("1. release-cut"));
    expect(text).toContain("line 29");
    expect(text).not.toContain("[truncated");
  });

  it("caps load at 2000 lines and 50 KB with exactly one truncation line (E33)", () => {
    const lines = (n: number): string => Array.from({ length: n }, () => "x").join("\n");
    const run = (raw: string): string => {
      const e = entry("big", "big skill");
      writeFileSync(e.filePath, raw); // exact bytes: no front matter
      return bind([e]).text({ query: "big", load: true });
    };
    const over = run(lines(LOAD_MAX_LINES + 1));
    expect(over.match(/\[truncated/g)).toHaveLength(1);
    expect(over).toContain(`first ${LOAD_MAX_LINES} of`);
    const bytes = (n: number): string => "a".repeat(n);
    expect(run(bytes(LOAD_MAX_BYTES))).not.toContain("[truncated");
    const overBytes = run(bytes(LOAD_MAX_BYTES + 1));
    expect(overBytes.match(/\[truncated/g)).toHaveLength(1);
    expect(overBytes).toContain("bytes");
  });

  it("reports an unreadable top-hit file as one line without throwing (X1)", () => {
    const e = entry("gone", "vanishing skill");
    const t = bind([e]);
    rmSync(e.filePath);
    const text = t.text({ query: "vanishing", load: true });
    expect(text).toContain("1. gone");
    expect(text.match(/Could not load/g)).toHaveLength(1);
  });

  it("answers with an empty catalogue before the first run", () => {
    const sm = {};
    startSession(sm, dir);
    const out = skillSearchDefinition().execute("id", { query: "x" }, undefined, undefined, { sessionManager: sm });
    expect(out.content[0]?.text).toContain("catalogue: 0 skills");
  });
});
