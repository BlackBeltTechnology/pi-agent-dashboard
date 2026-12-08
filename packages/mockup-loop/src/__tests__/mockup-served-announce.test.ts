/**
 * `mockup:served` — the serve tools announce a started server to the host (R4). Neutral package event
 * `{kind, port, path, title?, pending?, signal}`: the FIRST listener sets `pending` synchronously, the tool waits at most
 * 2 s, no listener = no wait, a malformed answer = unanswered. The result text branches answered / unanswered and names
 * no host. Same rules as the `mock-site:base-reservation` probe (see mock-site-reservation-wait.test.ts).
 * See change: enable-remote-preview-origins-by-default (D5; test-plan #RE9, tool half).
 */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import frontendMockupLoop from "../extension.js";
import { children } from "../mock-site-serve.js";
import { announceServed, SERVED_EVENT, SERVED_WAIT_MS } from "../served-announce.js";
import { freePort, makeFakeLauncherProject } from "./mock-site-fake-launcher";

type Probe = { kind: string; port: number; path: string; title?: string; pending?: unknown; signal: AbortSignal };
type Tool = { name: string; execute: (id: string, p: any, s?: unknown, u?: unknown, ctx?: { cwd?: string }) => Promise<{ content: { text: string }[]; details: any }> };

/** A bus whose listeners run in registration order and see `pending` already set by an earlier one. */
function bus(listeners: Array<(p: Probe) => void>) {
  const emitted: Probe[] = [];
  const other: string[] = [];
  return {
    emitted,
    other,
    events: {
      emit: (channel: string, d: unknown) => {
        if (channel !== SERVED_EVENT) { other.push(channel); return; }
        emitted.push(d as Probe);
        for (const l of listeners) l(d as Probe);
      },
    },
  };
}
const info = { kind: "mockup" as const, port: 5299, path: "/abc/", title: "Mockup" };

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const c of children.values()) c.kill("SIGKILL");
  children.clear();
  for (const r of roots.splice(0)) fs.rmSync(r, { recursive: true, force: true });
});
const roots: string[] = [];

describe("T.RE9 — announceServed (the emitter rules)", () => {
  it("the wait is 2000 ms and the event name is `mockup:served`", () => {
    expect(SERVED_WAIT_MS).toBe(2000);
    expect(SERVED_EVENT).toBe("mockup:served");
  });

  it("no events object, or no listener: unanswered without waiting, signal not aborted", async () => {
    vi.useFakeTimers(); // nothing advances the clock: a wait on `SERVED_WAIT_MS` would never settle and fail the case on the package testTimeout
    expect(await announceServed(undefined, info)).toBe(false);
    const b = bus([]);
    expect(await announceServed(b.events, info)).toBe(false);
    expect(b.emitted).toHaveLength(1);
    expect(b.emitted[0]).toMatchObject({ kind: "mockup", port: 5299, path: "/abc/", title: "Mockup" });
    expect(b.emitted[0].signal.aborted).toBe(false);
  });

  it("a throwing emit is unanswered without waiting", async () => {
    vi.useFakeTimers(); // never advanced: a wait would hang here
    expect(await announceServed({ emit: () => { throw new Error("boom"); } }, info)).toBe(false);
  });

  it("one listener answering {shown:'canvas'} → answered; a `null` answer → unanswered, signal untouched", async () => {
    const yes = bus([(p) => { p.pending = Promise.resolve({ shown: "canvas", extra: 1 }); }]);
    expect(await announceServed(yes.events, info)).toBe(true);
    expect(yes.emitted[0].signal.aborted).toBe(false);
    const no = bus([(p) => { p.pending = Promise.resolve(null); }]);
    expect(await announceServed(no.events, info)).toBe(false);
    expect(no.emitted[0].signal.aborted).toBe(false);
  });

  it("first listener wins: a second listener sees `pending` set and does not overwrite it", async () => {
    const seen: boolean[] = [];
    const b = bus([
      (p) => { if (p.pending === undefined) p.pending = Promise.resolve({ shown: "canvas" }); },
      (p) => { seen.push(p.pending !== undefined); if (p.pending === undefined) p.pending = Promise.resolve(null); },
    ]);
    expect(await announceServed(b.events, info)).toBe(true);
    expect(seen).toEqual([true]);
  });

  it("malformed answers ({shown:42}, a string, {}, undefined, true) and a rejection are unanswered", async () => {
    for (const answer of [{ shown: 42 }, "canvas", {}, undefined, true, { shown: "other" }, "reject"]) {
      const b = bus([(p) => { p.pending = answer === "reject" ? Promise.reject(new Error("no")) : Promise.resolve(answer); }]);
      expect(await announceServed(b.events, info), JSON.stringify(answer)).toBe(false);
    }
  });

  it("an answer at 1.9 s is used; at 2.1 s it is ignored and the signal is aborted", async () => {
    vi.useFakeTimers();
    for (const [delay, expected] of [[1900, true], [2100, false]] as const) {
      const b = bus([(p) => { p.pending = new Promise((r) => setTimeout(() => r({ shown: "canvas" }), delay)); }]);
      const p = announceServed(b.events, info);
      await vi.advanceTimersByTimeAsync(2200);
      expect(await p, `answer at ${delay} ms`).toBe(expected);
      expect(b.emitted[0].signal.aborted, `answer at ${delay} ms`).toBe(!expected);
    }
  });
});

const fakePi = (b: ReturnType<typeof bus> | undefined) => {
  const tools = new Map<string, Tool>();
  const pi: any = { registerTool: (t: Tool) => tools.set(t.name, t), registerCommand() {}, on() {}, ...(b ? { events: b.events } : {}) };
  frontendMockupLoop(pi);
  return tools;
};
const answered = () => bus([(p) => { if (p.pending === undefined) p.pending = Promise.resolve({ shown: "canvas" }); }]);

describe("T.RE9 — serve_mockup announces and branches its text", () => {
  const start = async (b: ReturnType<typeof bus> | undefined, extra: Record<string, unknown> = {}) => {
    const cwd = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "served-mockup-")));
    roots.push(cwd);
    fs.writeFileSync(path.join(cwd, "index.html"), "<h1>x</h1>");
    const tool = fakePi(b).get("serve_mockup")!;
    const r = await tool.execute("t", { dir: ".", ...extra }, undefined, undefined, { cwd });
    const stop = () => tool.execute("t", { stop: true, port: r.details.port });
    return { r, text: r.content[0].text, d: r.details, stop };
  };

  it("host answered: says shown + tap the chip + any device, labels localhost 'this machine only', names no host", async () => {
    const b = answered();
    const { text, d, stop } = await start(b);
    const token = /\/([0-9a-f]{32})\/$/.exec(d.local)![1];
    expect(b.emitted).toHaveLength(1);
    expect(b.emitted[0]).toMatchObject({ kind: "mockup", port: d.port, path: `/${token}/` });
    expect(text).toMatch(/Shown by the host/);
    expect(text).toMatch(/tap the chip/);
    expect(text).toMatch(/any device/);
    expect(text).toContain(`local (this machine only): ${d.local}`);
    expect(text).not.toMatch(/^\s*local: /m); // localhost is never the only / unlabelled link when answered
    expect(text).not.toMatch(/canvas|dashboard/i);
    expect(d.shown).toBe(true);
    await stop();
  });

  it("host answered + lan:true: the LAN URL is labelled address-dependent", async () => {
    const { text, d, stop } = await start(answered(), { lan: true });
    if (d.lan) expect(text).toMatch(/LAN \(address-dependent\): http:\/\//);
    expect(text).toContain("(this machine only)");
    await stop();
  });

  it("no host answers: no wait; localhost is machine-local, LAN is address-dependent, a remote viewer needs the host's preview facility; no host named", async () => {
    const timers = vi.spyOn(globalThis, "setTimeout");
    const b = bus([]);
    const { text, d, stop } = await start(b, { lan: true });
    expect(timers.mock.calls.filter(([, ms]) => ms === SERVED_WAIT_MS)).toHaveLength(0); // no listener: the announce wait is never armed
    timers.mockRestore();
    expect(b.emitted).toHaveLength(1);
    expect(text).toContain(`local: ${d.local}`);
    expect(text).toMatch(/`localhost` is local to this machine/);
    expect(text).toMatch(/LAN URL depends on the address/);
    expect(text).toMatch(/remote viewer needs the host's own preview facility/);
    expect(text).not.toMatch(/canvas|dashboard/i);
    expect(text).not.toContain("this machine only)");
    expect(d.shown).toBeUndefined();
    await stop();
  });

  it("no `pi.events` at all behaves like no host", async () => {
    const { text, stop } = await start(undefined);
    expect(text).toMatch(/remote viewer needs the host's own preview facility/);
    await stop();
  });

  it("a failed start announces nothing", async () => {
    const b = answered();
    const tool = fakePi(b).get("serve_mockup")!;
    await tool.execute("t", { dir: "/definitely/not/here" }, undefined, undefined, { cwd: os.tmpdir() });
    expect(b.emitted).toHaveLength(0);
  });
});

describe("T.RE9 — serve_mock_site announces and branches its text", () => {
  const start = async (b: ReturnType<typeof bus>, extra: Record<string, unknown> = {}) => {
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    const tool = fakePi(b).get("serve_mock_site")!;
    const port = await freePort();
    const r = await tool.execute("t", { dir: root, port, ...extra });
    return { text: r.content[0].text, d: r.details, port, stop: () => tool.execute("t", { stop: true, port }) };
  };

  it("host answered: announces {kind:'mock-site', port, path:'/'} and labels localhost 'this machine only'", async () => {
    const b = answered();
    const { text, port, stop } = await start(b);
    expect(b.emitted.filter((p) => p.kind === "mock-site")).toHaveLength(1);
    expect(b.emitted[0]).toMatchObject({ kind: "mock-site", port, path: "/" });
    expect(text).toMatch(/Shown by the host/);
    expect(text).toMatch(/tap the chip/);
    expect(text).toMatch(/any device/);
    expect(text).toContain(`local (this machine only): http://localhost:${port}`);
    expect(text).not.toMatch(/canvas|dashboard/i);
    await stop();
  });

  it("no host answers: the existing text plus the machine-local note; names no host", async () => {
    const b = bus([]);
    const { text, port, stop } = await start(b);
    expect(b.emitted[0]).toMatchObject({ kind: "mock-site", port, path: "/" });
    expect(text).toContain(`  local: http://localhost:${port}`);
    expect(text).toMatch(/`localhost` is local to this machine/);
    expect(text).toMatch(/remote viewer needs the host's own preview facility/);
    expect(text).not.toMatch(/canvas|dashboard/i);
    await stop();
  });

  it("a failed start (reserved port) announces nothing", async () => {
    const b = answered();
    const { root } = makeFakeLauncherProject();
    roots.push(root);
    const tool = fakePi(b).get("serve_mock_site")!;
    await tool.execute("t", { dir: root, port: 8000 });
    expect(b.emitted).toHaveLength(0);
  });
});
