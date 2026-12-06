/**
 * CLI presence and version floor (test-plan #BE7). See change: add-dashboard-browser-tool.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { makeHarness, resetBrowserState } from "./browser-tool-harness.js";

beforeEach(resetBrowserState);

const versionImpl = (out: string, code = 0) => (argv: string[]) => (argv[0] === "--version" ? { code, stdout: out } : undefined);

describe("version floor", () => {
  for (const [out, runs] of [["0.41.1", false], ["0.41.2", true], ["0.41.10", true], ["0.9.9", false], ["0.100.0", true], ["1.0.0", true], ["0.27.1", false], ["v0.41.2", true], ["agent-browser 0.41.2", true], ["0.41.2-beta.1", true]] as const) {
    it(`${out} → ${runs ? "runs" : "refused"}`, async () => {
      const h = makeHarness(versionImpl(out));
      const r = await h.run("open https://x");
      expect(Boolean(r.isError)).toBe(!runs);
      if (!runs) {
        expect(h.text(r)).toContain("npm install -g agent-browser");
        expect(h.text(r)).toContain("agent-browser install");
        expect(h.calls.filter((c) => c[0] !== "--version")).toHaveLength(0);
      }
    });
  }

  for (const out of ["unknown", ""]) {
    it(`garbage "${out}" → cannot determine`, async () => {
      const h = makeHarness(versionImpl(out));
      const r = await h.run("open https://x");
      expect(r.isError).toBe(true);
      expect(h.text(r)).toContain("cannot determine agent-browser version");
    });
  }

  it("never runs an install", async () => {
    const h = makeHarness(versionImpl("0.1.0"));
    await h.run("open https://x");
    expect(h.calls.some((c) => c.includes("install") && c[0] !== "--version")).toBe(false);
    expect(h.exec.mock.calls.every((c) => c[0] === "agent-browser")).toBe(true);
  });

  it("ENOENT (CLI missing) → not installed, sequence then works once installed", async () => {
    let installed = false;
    const h = makeHarness((argv) => (argv[0] === "--version" ? (installed ? { code: 0, stdout: "0.41.2" } : { code: 127, stderr: "spawn agent-browser ENOENT" }) : undefined));
    const r = await h.run("open https://x");
    expect(r.isError).toBe(true);
    expect(h.text(r)).toContain("npm install -g agent-browser");
    installed = true;
    expect((await h.run("open https://x")).isError).toBeFalsy();
  });

  it("caches a success (5 calls → 1 probe) but not a failure", async () => {
    const h = makeHarness();
    for (let i = 0; i < 5; i++) await h.run("snapshot -i");
    expect(h.calls.filter((c) => c[0] === "--version")).toHaveLength(1);
    const f = makeHarness(versionImpl("0.1.0"));
    await f.run("snapshot");
    await f.run("snapshot");
    expect(f.calls.filter((c) => c[0] === "--version")).toHaveLength(2);
  });

  it("PI_BROWSER_ALLOW_OLD_CLI=1 runs with exactly one warning line", async () => {
    const h = makeHarness(versionImpl("0.27.1"), { env: { PI_BROWSER_ALLOW_OLD_CLI: "1" } });
    const a = await h.run("open https://x");
    const b = await h.run("snapshot");
    expect(a.isError).toBeFalsy();
    expect(h.text(a).match(/warning: agent-browser 0\.27\.1/g)).toHaveLength(1);
    expect(h.text(b)).not.toContain("warning:");
  });

  it("win32 → not supported yet, 0 exec", async () => {
    const h = makeHarness(undefined, { platform: "win32" });
    const r = await h.run("open https://x");
    expect(r.isError).toBe(true);
    expect(h.text(r)).toContain("not supported yet");
    expect(h.calls).toEqual([]);
  });
});
