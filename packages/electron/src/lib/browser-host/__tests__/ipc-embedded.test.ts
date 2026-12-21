/**
 * Embedded (Electron WebContentsView) link through the operator browser host.
 * See change: add-electron-local-agent-browser.
 */
import { EventEmitter } from "node:events";
import { type BrowserHostConnectAnswer, BROWSER_HOST_CHANNELS as CH } from "../contract.js";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";
import { isTrustedSenderUrl, type SenderEventLike } from "../../ipc-trust.js";
import type { DialogPort } from "../consent.js";
import { type BrowserHost, createBrowserHost } from "../ipc.js";

import { fakeCrypto, tempDir, until } from "./fixtures.js";

const LOCAL = "http://localhost:8000";
const TARGET = "http://192.168.16.204:8000";
const LINK = "link-aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const EMB = "electron-embedded";
type Handler = (event: unknown, ...a: unknown[]) => unknown;
class FakeIpcMain {
  handlers = new Map<string, Handler>(); listeners = new Map<string, Handler>();
  handle(c: string, h: Handler) { this.handlers.set(c, h); }
  removeHandler(c: string) { this.handlers.delete(c); }
  on(c: string, h: Handler) { this.listeners.set(c, h); }
  removeListener(c: string) { this.listeners.delete(c); }
}
let tmp: ReturnType<typeof tempDir>; let ipc: FakeIpcMain; let host: BrowserHost;
let win: EventEmitter & { webContents: EventEmitter & { send: ReturnType<typeof vi.fn>; isDestroyed: () => boolean } };
let dialogShow: Mock<(o: unknown, s: AbortSignal) => Promise<number>>;
let canOpen: boolean; let launches: string[]; let logs: string[]; let created: FakeLink[]; let sendHook: ((d: string) => void) | null;
class FakeLink { started = false; disposed = false; received: string[] = []; actions: string[] = [];
  placed: unknown[] = [];
  place(t: number, r: unknown) { this.placed.push([t, r]); return t !== 99; }
  control(a: "popOut" | "dock") { this.actions.push(a); return { ok: true, poppedOut: a === "popOut" }; }
  start() { this.started = true; } handleMessage(d: string) { this.received.push(d); } dispose() { this.disposed = true; } }
const local = () => ({ sender: win.webContents, senderFrame: { url: `${LOCAL}/` } });
const invoke = (c: string, ...a: unknown[]) => ipc.handlers.get(c)!(local(), ...a);
const fire = (c: string, ...a: unknown[]) => ipc.listeners.get(c)!(local(), ...a);
const pushes = <T>(ch: string): T[] => win.webContents.send.mock.calls.filter((c) => c[0] === ch).map((c) => c[1] as T);
const answers = () => pushes<BrowserHostConnectAnswer>(CH.connectAnswer);
const extEvents = () => pushes<{ kind: string; linkId: string; data?: string }>(CH.extEvent);
const req = (over: Record<string, unknown> = {}) => ({ requestId: "R1", linkId: LINK, instanceId: "i", profileDirectory: EMB, serverLabel: "s", ...over });

beforeEach(() => {
  tmp = tempDir(); launches = []; created = []; canOpen = false; logs = [];
  dialogShow = vi.fn(async () => 0);
  const wc = Object.assign(new EventEmitter(), { send: vi.fn(), isDestroyed: () => false });
  win = Object.assign(new EventEmitter(), { webContents: wc });
  ipc = new FakeIpcMain();
  host = createBrowserHost({
    ipcMain: ipc, isTrustedSender: (e: SenderEventLike) => isTrustedSenderUrl(e.senderFrame?.url, { loadingPagePath: "/x/loading.html", localPort: 8000 }),
    dir: tmp.dir, crypto: fakeCrypto(), platform: "linux", hostLabel: () => "h",
    chrome: { canOpen: () => canOpen, listProfiles: async () => [{ profileDirectory: "Default", label: "Me", installed: true }] },
    dialog: { show: (...a: Parameters<DialogPort["show"]>) => dialogShow(...a) } as DialogPort,
    launch: (c, a) => void launches.push(c + a.join(" ")),
    fetchImpl: (async () => ({ ok: true, json: async () => ({ instanceId: "I1" }) })) as never,
    log: (line) => void logs.push(line),
    embedded: { profileDirectory: EMB, label: "Electron (embedded)", create: (send) => { sendHook = send; const l = new FakeLink(); created.push(l); return l; } },
  });
  host.attachWindow(win as never);
});
afterEach(() => { host.dispose(); tmp.cleanup(); });

describe("embedded link (add-electron-local-agent-browser)", () => {
  it("connects without Chrome, a shim or a launch; consent still asked; open then start; answer ok", async () => {
    await invoke(CH.setTarget, TARGET);
    await invoke(CH.connect, req());
    await until(() => answers().length === 1);
    expect(answers()[0]).toEqual({ requestId: "R1", ok: true });
    expect(dialogShow).toHaveBeenCalledTimes(1);
    expect(launches).toEqual([]);
    expect(created[0]!.started).toBe(true);
    expect(extEvents()[0]).toEqual({ kind: "open", linkId: LINK });
  });

  it("host -> server frames are pushed as data events; server -> host frames reach the link", async () => {
    await invoke(CH.setTarget, TARGET); await invoke(CH.connect, req());
    await until(() => created.length === 1);
    sendHook!("hello");
    expect(extEvents().find((e) => e.kind === "data")).toEqual({ kind: "data", linkId: LINK, data: "hello" });
    fire(CH.extSend, LINK, "cmd");
    expect(created[0]!.received).toEqual(["cmd"]);
  });

  it("denied consent -> denied, nothing created", async () => {
    dialogShow.mockResolvedValue(2);
    await invoke(CH.setTarget, TARGET); await invoke(CH.connect, req());
    await until(() => answers().length === 1);
    expect(answers()[0]).toEqual({ requestId: "R1", ok: false, reason: "denied" });
    expect(created).toEqual([]);
  });

  it("extClose and a target change dispose the link", async () => {
    await invoke(CH.setTarget, TARGET); await invoke(CH.connect, req());
    await until(() => created.length === 1);
    fire(CH.extClose, LINK, 1000);
    expect(created[0]!.disposed).toBe(true);
    await invoke(CH.connect, req({ requestId: "R2", linkId: "link-bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb" }));
    await until(() => created.length === 2);
    await invoke(CH.setTarget, "http://192.168.16.205:8000");
    expect(created[1]!.disposed).toBe(true);
  });

  it("window navigation disposes the link", async () => {
    await invoke(CH.setTarget, TARGET); await invoke(CH.connect, req());
    await until(() => created.length === 1);
    win.webContents.emit("did-navigate");
    expect(created[0]!.disposed).toBe(true);
  });

  it("the embedded profile is listed in the registration while Chrome is absent", async () => {
    const id = (await invoke(CH.identity)) as { profiles?: Array<{ profileDirectory: string }> } | null;
    expect(JSON.stringify(id)).toContain(EMB);
  });

  it("works with no Chrome installed (canOpen=false); a Chrome profile still fails no-chrome", async () => {
    await invoke(CH.setTarget, TARGET);
    await invoke(CH.connect, req({ requestId: "R3", linkId: "link-cccccccccccccccccccccccccccccccc", profileDirectory: "Default" }));
    await until(() => answers().length === 1);
    expect(answers()[0]).toEqual({ requestId: "R3", ok: false, reason: "no-chrome" });
  });

  it("embedded controls reach the latest link; none / invalid are refused", async () => {
    expect(await invoke(CH.embedded, "popOut")).toEqual({ ok: false, reason: "no-embedded-link" });
    await invoke(CH.setTarget, TARGET); await invoke(CH.connect, req());
    await until(() => created.length === 1);
    expect(await invoke(CH.embedded, "popOut")).toEqual({ ok: true, poppedOut: true });
    expect(await invoke(CH.embedded, "dock")).toEqual({ ok: true, poppedOut: false });
    expect(created[0]!.actions).toEqual(["popOut", "dock"]);
    expect(await invoke(CH.embedded, "rm -rf")).toEqual({ ok: false, reason: "invalid" });
  });

  // Task 3.2: `[browser-embedded]` log tag; never the linkId.
  it("logs link open / pop-out / dock / close under [browser-embedded], without the linkId", async () => {
    await invoke(CH.setTarget, TARGET); await invoke(CH.connect, req());
    await until(() => created.length === 1);
    await invoke(CH.embedded, "popOut");
    await invoke(CH.embedded, "dock");
    fire(CH.extClose, LINK, 1000);
    const tagged = logs.filter((l) => l.startsWith("[browser-embedded]"));
    expect(tagged).toEqual(["[browser-embedded] link open", "[browser-embedded] popOut", "[browser-embedded] dock", "[browser-embedded] link close"]);
    expect(logs.join("\n")).not.toContain(LINK);
  });

  it("embeddedPlace validates, rounds and forwards to the latest link", async () => {
    expect(await invoke(CH.embeddedPlace, { tabId: 1, rect: null })).toEqual({ ok: false, reason: "no-embedded-link" });
    await invoke(CH.setTarget, TARGET); await invoke(CH.connect, req());
    await until(() => created.length === 1);
    expect(await invoke(CH.embeddedPlace, { tabId: 1, rect: { x: 1.4, y: 2.6, width: 300.2, height: 200 } })).toEqual({ ok: true });
    expect(await invoke(CH.embeddedPlace, { tabId: 1, rect: null })).toEqual({ ok: true });
    expect(created[0]!.placed).toEqual([[1, { x: 1, y: 3, width: 300, height: 200 }], [1, null]]);
    expect(await invoke(CH.embeddedPlace, { tabId: 99, rect: null })).toEqual({ ok: false, reason: "failed" });
    for (const bad of [{ tabId: -1, rect: null }, { tabId: 1.5, rect: null }, { tabId: 1, rect: { x: 0, y: 0, width: 0, height: 5 } }, { tabId: 1, rect: { x: 1e9, y: 0, width: 5, height: 5 } }, { tabId: 1, rect: { x: "a", y: 0, width: 5, height: 5 } }, null, "x"]) {
      expect(await invoke(CH.embeddedPlace, bad)).toEqual({ ok: false, reason: "invalid" });
    }
  });
});
