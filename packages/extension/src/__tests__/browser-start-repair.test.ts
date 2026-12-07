/**
 * Start repair (test-plan #BX1). See change: add-dashboard-browser-tool.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { sessionName } from "../browser-tool.js";
import { makeHarness, OWN, resetBrowserState } from "./browser-tool-harness.js";

let home: string;
let dir: string;
const OTHER = sessionName("some-other-session");
const EXTS = ["sock", "pid", "version", "stream", "engine"];
const LIVE = 4242;

function seed(name: string, pid?: string) {
  for (const e of EXTS) if (!(e === "pid" && pid === undefined)) fs.writeFileSync(path.join(dir, `${name}.${e}`), e === "pid" ? (pid as string) : "x");
  fs.writeFileSync(path.join(dir, `${name}.log`), "log");
}
const exists = (name: string, ext: string) => fs.existsSync(path.join(dir, `${name}.${ext}`));

beforeEach(() => {
  resetBrowserState();
  home = fs.mkdtempSync(path.join(os.tmpdir(), "bt-home-"));
  dir = path.join(home, ".agent-browser");
  fs.mkdirSync(dir);
});
afterEach(() => fs.rmSync(home, { recursive: true, force: true }));

/** First `failures` non-probe, non-close calls fail with `msg`. */
function failing(failures: number, msg: string) {
  let n = 0;
  return (argv: string[]) => {
    if (argv[0] === "--version" || argv.includes("close")) return undefined;
    if (n++ < failures) return { code: 1, stderr: msg };
    return undefined;
  };
}
const mk = (impl: (a: string[]) => unknown, alive: (pid: number) => boolean = () => false) =>
  makeHarness(impl as never, { homedir: () => home, isPidAlive: alive });
const closeCalls = (h: ReturnType<typeof makeHarness>) => h.calls.filter((c) => c.includes("close"));

describe("repair", () => {
  for (const msg of ["Daemon failed to start", "Daemon process exited during startup"]) {
    for (const pid of [undefined, "", "abc", "12abc", "0", "-1", "1e3", "99999999999", String(999999)]) {
      it(`${msg} with own pid ${JSON.stringify(pid)} (dead/unparseable) → own files removed, close, one retry`, async () => {
        seed(OWN, pid);
        seed(OTHER, "1");
        fs.writeFileSync(path.join(dir, "default.sock"), "d");
        const killSpy = vi.spyOn(process, "kill");
        const h = mk(failing(1, msg));
        const r = await h.run("open https://x");
        expect(r.isError).toBeFalsy();
        for (const e of EXTS) expect(exists(OWN, e)).toBe(false);
        expect(exists(OWN, "log")).toBe(true);
        for (const e of EXTS) expect(exists(OTHER, e)).toBe(e !== "pid" || true);
        expect(exists("default", "sock")).toBe(true);
        expect(closeCalls(h)).toEqual([["--session", OWN, "close"]]);
        expect(h.calls.filter((c) => c.includes("open"))).toHaveLength(2);
        for (const c of killSpy.mock.calls) expect(c[0]).toBeGreaterThan(0);
        killSpy.mockRestore();
      });
    }
  }

  it("a padded pid ' 42 \\n' parses; dead → files removed", async () => {
    seed(OWN, " 42 \n");
    const alive = vi.fn(() => false);
    const h = mk(failing(1, "Daemon failed to start"), alive);
    await h.run("open https://x");
    expect(alive).toHaveBeenCalledWith(42);
    expect(exists(OWN, "sock")).toBe(false);
  });

  it("version mismatch with a live pid keeps the files, runs close, retries once", async () => {
    seed(OWN, String(LIVE));
    const h = mk(failing(1, "Daemon version mismatch detected"), (p) => p === LIVE);
    const r = await h.run("open https://x");
    expect(r.isError).toBeFalsy();
    for (const e of EXTS) expect(exists(OWN, e)).toBe(true);
    expect(closeCalls(h)).toHaveLength(1);
    expect(h.calls.filter((c) => c.includes("open"))).toHaveLength(2);
  });

  it("second failure → 'visual check NOT done', agent-browser doctor, 3 exec (+probe), never doctor --fix / --all", async () => {
    seed(OWN, "x");
    const h = mk(failing(2, "Daemon failed to start"));
    const r = await h.run("open https://x");
    const text = h.text(r);
    expect(r.isError).toBe(true);
    expect(text).toMatch(/visual check/i);
    expect(text).toMatch(/NOT done/i);
    expect(text).toContain("agent-browser doctor");
    expect(h.calls.filter((c) => c[0] !== "--version")).toHaveLength(3);
    expect(h.calls.flat()).not.toContain("--fix");
    expect(h.calls.flat()).not.toContain("--all");
  });

  it("connect failing with a start error: 1 exec, no close, no unlink, hint", async () => {
    seed(OWN, "x");
    const h = mk(failing(5, "Daemon failed to start"));
    const r = await h.run("connect ws://h/ws/browser-cdp/g?ticket=SECRET");
    expect(h.calls.filter((c) => c[0] !== "--version")).toHaveLength(1);
    expect(closeCalls(h)).toHaveLength(0);
    for (const e of EXTS) expect(exists(OWN, e)).toBe(true);
    expect(h.text(r)).toContain("run any other command first");
    expect(h.text(r)).toContain("browser_connect");
    expect(h.text(r)).not.toContain("SECRET");
  });
});
