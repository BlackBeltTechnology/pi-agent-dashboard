/**
 * Session naming and explicit `--session` (test-plan #BE2). See change: add-dashboard-browser-tool.
 */
import { createHash } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { buildArgv, sessionName } from "../browser-tool.js";
import { makeHarness, resetBrowserState, SID } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

describe("sessionName", () => {
  it("is pi- + 10 hex of SHA-256, stable, and distinct for UUIDv7 ids differing only at the tail", () => {
    const a = "0190a000-0000-7000-8000-000000000001";
    const b = "0190a000-0000-7000-8000-000000000002";
    expect(sessionName(a)).toMatch(/^pi-[0-9a-f]{10}$/);
    expect(sessionName(a)).toBe(`pi-${createHash("sha256").update(a).digest("hex").slice(0, 10)}`);
    expect(sessionName(a)).toBe(sessionName(a));
    expect(sessionName(a)).not.toBe(sessionName(b));
  });
});

describe("buildArgv", () => {
  it("puts --session first and keeps the command verbatim", () => {
    const r = buildArgv(["open", "https://x"], "pi-abc");
    expect(r).toMatchObject({ ok: true, argv: ["--session", "pi-abc", "open", "https://x"], session: "pi-abc", own: true, verb: "open" });
  });
  it("honours an explicit --session X / --session=X without adding a second one", () => {
    expect(buildArgv(["--session", "mytask", "open", "u"], "pi-abc")).toMatchObject({ ok: true, argv: ["--session", "mytask", "open", "u"], session: "mytask", own: false });
    expect(buildArgv(["--session=mytask", "open", "u"], "pi-abc")).toMatchObject({ ok: true, session: "mytask", own: false });
  });
  for (const bad of [["--session", "default", "open", "u"], ["--session=default", "open"], ["--session=", "open"], ["--session", "", "open"], ["open", "--session"]]) {
    it(`refuses ${JSON.stringify(bad)}`, () => {
      const r = buildArgv(bad, "pi-abc");
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toContain("pi-abc");
    });
  }
});

describe("execute session handling", () => {
  it("uses the own name, ignores ambient AGENT_BROWSER_SESSION, and names it in the first result text", async () => {
    const prev = process.env.AGENT_BROWSER_SESSION;
    process.env.AGENT_BROWSER_SESSION = "other";
    try {
      const h = makeHarness();
      const r = await h.run("open https://x");
      const own = sessionName(SID);
      expect(h.calls.at(-1)).toEqual(["--session", own, "open", "https://x"]);
      expect(h.text(r)).toContain(own);
      expect(r.details.session).toBe(own);
      expect(h.calls.flat()).not.toContain("other");
    } finally {
      if (prev === undefined) delete process.env.AGENT_BROWSER_SESSION;
      else process.env.AGENT_BROWSER_SESSION = prev;
    }
  });

  it("an explicit session passes through, is named, and is refused when default/empty/trailing (0 exec)", async () => {
    const h = makeHarness();
    const ok = await h.run("--session mytask open https://x");
    expect(h.calls.at(-1)).toEqual(["--session", "mytask", "open", "https://x"]);
    expect(h.text(ok)).toContain("mytask");
    const before = h.calls.length;
    for (const cmd of ["--session default open u", "--session=default open u", "--session= open u", '--session "" open u', "open --session"]) {
      const r = await h.run(cmd);
      expect(r.isError).toBe(true);
      expect(h.text(r)).toContain("--session");
    }
    expect(h.calls.length).toBe(before);
  });

  it("the version probe carries no --session", async () => {
    const h = makeHarness();
    await h.run("open https://x");
    expect(h.calls[0]).toEqual(["--version"]);
  });
});
