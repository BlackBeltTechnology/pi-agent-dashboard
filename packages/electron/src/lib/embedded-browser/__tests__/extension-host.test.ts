import { describe, expect, it } from "vitest";
import { EmbeddedExtensionHost, type EmbeddedView, type ViewFactory } from "../extension-host.js";

class FakeView implements EmbeddedView {
  attached = false;
  closed = false;
  sent: Array<{ method: string; params?: object; sessionId?: string }> = [];
  private msg: Array<(m: string, p: object | undefined, s?: string) => void> = [];
  private det: Array<(r: string) => void> = [];
  private opn: Array<(u: string) => void> = [];
  url: string;
  constructor(url: string) { this.url = url; }
  getUrl() { return this.url; }
  getTitle() { return "t"; }
  attach() { this.attached = true; }
  detach() { this.attached = false; }
  async send(method: string, params?: object, sessionId?: string) {
    this.sent.push({ method, params, sessionId });
    if (method === "boom") throw new Error("kaboom");
    return { ok: method };
  }
  onMessage(cb: (m: string, p: object | undefined, s?: string) => void) { this.msg.push(cb); }
  onDetach(cb: (r: string) => void) { this.det.push(cb); }
  onOpen(cb: (u: string) => void) { this.opn.push(cb); }
  placed: Array<unknown> = [];
  place(r: unknown) { this.placed.push(r); }
  close() { this.closed = true; }
  emit(m: string, p?: object, s?: string) { for (const f of this.msg) f(m, p, s); }
  emitDetach(r: string) { for (const f of this.det) f(r); }
  emitOpen(u: string) { for (const f of this.opn) f(u); }
}

function setup() {
  const views: FakeView[] = [];
  const out: any[] = [];
  const factory: ViewFactory = (o) => { const v = new FakeView(o.url); views.push(v); return v; };
  const host = new EmbeddedExtensionHost({ createView: factory, send: (s) => out.push(JSON.parse(s)) });
  const call = async (id: number, method: string, params: unknown[]) => {
    host.handleMessage(JSON.stringify({ id, method, params }));
    await new Promise((r) => setTimeout(r, 0));
    return out.find((m) => m.id === id);
  };
  return { views, out, host, call };
}

describe("EmbeddedExtensionHost handshake", () => {
  it("announces the initial tab then extension.initialized", () => {
    const { host, out } = setup();
    host.start();
    expect(out.map((m) => m.method)).toEqual(["chrome.tabs.onCreated", "extension.initialized"]);
    expect(out[0].params[0]).toMatchObject({ id: 1, windowId: 1, url: "about:blank", active: true });
  });
});

describe("EmbeddedExtensionHost commands", () => {
  it("attach/detach map to the view", async () => {
    const { host, views, call } = setup(); host.start();
    expect((await call(1, "chrome.debugger.attach", [{ tabId: 1 }, "1.3"])).error).toBeUndefined();
    expect(views[0].attached).toBe(true);
    await call(2, "chrome.debugger.detach", [{ tabId: 1 }]);
    expect(views[0].attached).toBe(false);
  });

  it("sendCommand forwards method, params and child sessionId", async () => {
    const { host, views, call } = setup(); host.start();
    const r = await call(1, "chrome.debugger.sendCommand", [{ tabId: 1, sessionId: "S1" }, "Page.enable", { a: 1 }]);
    expect(r.result).toEqual({ ok: "Page.enable" });
    expect(views[0].sent[0]).toEqual({ method: "Page.enable", params: { a: 1 }, sessionId: "S1" });
  });

  it("sendCommand failure becomes a string error", async () => {
    const { host, call } = setup(); host.start();
    const r = await call(1, "chrome.debugger.sendCommand", [{ tabId: 1 }, "boom"]);
    expect(r.error).toBe("kaboom");
  });

  it("unknown tab and unknown method are errors", async () => {
    const { host, call } = setup(); host.start();
    expect((await call(1, "chrome.debugger.attach", [{ tabId: 99 }, "1.3"])).error).toMatch(/No tab with id: 99/);
    expect((await call(2, "chrome.history.search", [])).error).toMatch(/Unsupported method/);
  });

  it("tabs.create makes a view, returns the tab and emits onCreated", async () => {
    const { host, views, out, call } = setup(); host.start(); out.length = 0;
    const r = await call(1, "chrome.tabs.create", [{ url: "https://example.com/" }]);
    expect(r.result).toMatchObject({ id: 2, url: "https://example.com/" });
    expect(views[1].url).toBe("https://example.com/");
    expect(out.some((m) => m.method === "chrome.tabs.onCreated" && m.params[0].id === 2)).toBe(true);
  });

  it("tabs.create refuses non-http(s)/about schemes", async () => {
    const { host, views, call } = setup(); host.start();
    for (const url of ["file:///etc/passwd", "javascript:alert(1)", "devtools://x", "chrome://settings"]) {
      expect((await call(Math.random() * 1e6 | 0, "chrome.tabs.create", [{ url }])).error).toMatch(/scheme/);
    }
    expect(views).toHaveLength(1);
  });

  it("sendCommand refuses Page.navigate to disallowed schemes but allows http(s)/about", async () => {
    const { host, views, call } = setup(); host.start();
    expect((await call(1, "chrome.debugger.sendCommand", [{ tabId: 1 }, "Page.navigate", { url: "file:///etc/hosts" }])).error).toMatch(/scheme/);
    expect((await call(2, "chrome.debugger.sendCommand", [{ tabId: 1 }, "Page.navigate", { url: "https://a.test/" }])).error).toBeUndefined();
    expect(views[0].sent.map((s) => s.method)).toEqual(["Page.navigate"]);
  });

  it("tabs.remove closes views and emits onRemoved", async () => {
    const { host, views, out, call } = setup(); host.start();
    await call(1, "chrome.tabs.create", [{ url: "https://a.test/" }]);
    out.length = 0;
    await call(2, "chrome.tabs.remove", [2]);
    expect(views[1].closed).toBe(true);
    expect(out.find((m) => m.method === "chrome.tabs.onRemoved").params).toEqual([2, { windowId: 1, isWindowClosing: false }]);
  });
});

describe("EmbeddedExtensionHost events", () => {
  it("relays view CDP events as chrome.debugger.onEvent with session", () => {
    const { host, views, out } = setup(); host.start(); out.length = 0;
    views[0].emit("Page.loadEventFired", { t: 1 });
    views[0].emit("Runtime.consoleAPICalled", { x: 1 }, "S9");
    expect(out[0]).toEqual({ method: "chrome.debugger.onEvent", params: [{ tabId: 1 }, "Page.loadEventFired", { t: 1 }] });
    expect(out[1].params[0]).toEqual({ tabId: 1, sessionId: "S9" });
  });

  it("relays debugger detach", () => {
    const { host, views, out } = setup(); host.start(); out.length = 0;
    views[0].emitDetach("target_closed");
    expect(out[0]).toEqual({ method: "chrome.debugger.onDetach", params: [{ tabId: 1 }, "target_closed"] });
  });

  it("window.open becomes a new tab with openerTabId; bad schemes are dropped", () => {
    const { host, views, out } = setup(); host.start(); out.length = 0;
    views[0].emitOpen("https://pop.test/");
    views[0].emitOpen("file:///x");
    expect(views).toHaveLength(2);
    expect(out).toHaveLength(1);
    expect(out[0].params[0]).toMatchObject({ id: 2, openerTabId: 1, url: "https://pop.test/" });
  });

  it("dispose closes every view and ignores later messages", async () => {
    const { host, views, out } = setup(); host.start(); out.length = 0;
    host.dispose();
    expect(views[0].closed).toBe(true);
    host.handleMessage(JSON.stringify({ id: 1, method: "chrome.tabs.remove", params: [1] }));
    await new Promise((r) => setTimeout(r, 0));
    expect(out).toEqual([]);
  });

  it("place() forwards the rect to the tab's view; unknown tab or view without place is false", () => {
    const { host, views } = setup(); host.start();
    expect(host.place(1, { x: 1, y: 2, width: 3, height: 4 })).toBe(true);
    expect(host.place(1, null)).toBe(true);
    expect(views[0].placed).toEqual([{ x: 1, y: 2, width: 3, height: 4 }, null]);
    expect(host.place(99, null)).toBe(false);
  });
});
