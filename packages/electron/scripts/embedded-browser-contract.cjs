/* Live contract check for the embedded browser host. Run:
 *   node packages/electron/scripts/embedded-browser-contract.cjs
 * Bundles the host + adapter with esbuild, runs them in the repo's Electron,
 * drives the extension-protocol wire (chrome.debugger/chrome.tabs) and prints PASS/FAIL.
 */
const { execFileSync, spawnSync } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const os = require("node:os");
const root = path.resolve(__dirname, "../../..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "emb-contract-"));
const src = path.join(__dirname, "../src/lib/embedded-browser");
const esbuild = path.join(root, "node_modules/.bin/esbuild");
const entry = path.join(tmp, "entry.ts");
fs.writeFileSync(entry, `
import { app, BrowserWindow, WebContentsView } from "electron";
import http from "node:http";
import { EmbeddedExtensionHost } from ${JSON.stringify(path.join(src, "extension-host.ts"))};
import { createEmbeddedPort } from ${JSON.stringify(path.join(src, "../browser-host/electron-main.ts"))};
import { createElectronViewFactory } from ${JSON.stringify(path.join(src, "electron-view.ts"))};
const results: string[] = []; let failed = 0;
const check = (n: string, ok: boolean, d = "") => { if (!ok) failed++; results.push((ok ? "PASS " : "FAIL ") + n + (d ? "  " + d : "")); };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const srv = http.createServer((q, r) => { r.setHeader("content-type", "text/html");
  r.end('<title>T</title><input id=i style="position:fixed;left:10px;top:10px;width:200px;height:30px"><a id=a target=_blank href="/new" style="position:fixed;left:10px;top:120px">n</a><div id=u></div><script>u.textContent=navigator.userAgent;window.state="keep"</script>'); }).listen(9557);
app.whenReady().then(async () => {
  const win = new BrowserWindow({ show: false, width: 800, height: 600 });
  const mainWin = new BrowserWindow({ show: false, width: 1000, height: 700 });
  const out: any[] = [];
  const host = new EmbeddedExtensionHost({
    createView: createElectronViewFactory({ WebContentsView, host: () => win, mainWindow: () => mainWin, partition: "persist:contract", bounds: () => ({ x: 0, y: 0, width: 800, height: 600 }) }),
    send: (s) => out.push(JSON.parse(s)),
  });
  let id = 0;
  const ackFrames = () => { for (const m of out) if (m.method === "chrome.debugger.onEvent" && m.params[1] === "Page.screencastFrame" && !m.acked) { m.acked = true; void call("chrome.debugger.sendCommand", [{ tabId: m.params[0].tabId }, "Page.screencastFrameAck", { sessionId: m.params[2].sessionId }]).catch(() => {}); } };
  setInterval(ackFrames, 20);
  const call = async (method: string, params: unknown[]) => { const i = ++id; host.handleMessage(JSON.stringify({ id: i, method, params }));
    for (let n = 0; n < 200; n++) { const r = out.find((m) => m.id === i); if (r) return r; await wait(25); } return { error: "timeout" }; };
  const cdp = (tabId: number, m: string, p?: object) => call("chrome.debugger.sendCommand", [{ tabId }, m, p]);
  host.start();
  check("handshake", out[0]?.method === "chrome.tabs.onCreated" && out[1]?.method === "extension.initialized");
  check("attach", !(await call("chrome.debugger.attach", [{ tabId: 1 }, "1.3"])).error);
  await cdp(1, "Page.enable");
  await cdp(1, "Page.navigate", { url: "http://127.0.0.1:9557/" }); await wait(800);
  const ua = (await cdp(1, "Runtime.evaluate", { expression: "navigator.userAgent" })).result?.result?.value ?? "";
  check("UA has no Electron token", ua.length > 0 && !/Electron\\//.test(ua), ua.slice(0, 60));
  await cdp(1, "Input.dispatchMouseEvent", { type: "mousePressed", x: 20, y: 25, button: "left", clickCount: 1 });
  await cdp(1, "Input.dispatchMouseEvent", { type: "mouseReleased", x: 20, y: 25, button: "left", clickCount: 1 });
  for (const ch of "hi") { await cdp(1, "Input.dispatchKeyEvent", { type: "keyDown", text: ch, key: ch }); await cdp(1, "Input.dispatchKeyEvent", { type: "keyUp", key: ch }); }
  const val = (await cdp(1, "Runtime.evaluate", { expression: "document.getElementById('i').value" })).result?.result?.value;
  check("CDP input typed", val === "hi", String(val));
  let frames = 0; const before = out.length;
  await cdp(1, "Page.startScreencast", { format: "jpeg" }); await wait(200);
  await cdp(1, "Runtime.evaluate", { expression: "setInterval(()=>{document.body.style.background='hsl('+Math.random()*360+',50%,50%)'},40)" });
  await wait(1500);
  frames = out.slice(before).filter((m) => m.method === "chrome.debugger.onEvent" && m.params[1] === "Page.screencastFrame").length;
  check("screencast frames via onEvent (hidden window)", frames > 10, "frames=" + frames);
  // window.open
  const n0 = out.length;
  await cdp(1, "Input.dispatchMouseEvent", { type: "mousePressed", x: 12, y: 128, button: "left", clickCount: 1 });
  await cdp(1, "Input.dispatchMouseEvent", { type: "mouseReleased", x: 12, y: 128, button: "left", clickCount: 1 }); await wait(500);
  const created = out.slice(n0).find((m) => m.method === "chrome.tabs.onCreated");
  check("target=_blank -> new tab (no native window)", !!created && created.params[0].openerTabId === 1 && BrowserWindow.getAllWindows().length === 2 /* host + fake main */, JSON.stringify(created?.params?.[0]) + " wins=" + BrowserWindow.getAllWindows().length + " evs=" + [...new Set(out.slice(n0).map((m) => m.method))].join(","));
  // tabs.create / bad scheme / remove
  const t = await call("chrome.tabs.create", [{ url: "http://127.0.0.1:9557/" }]);
  check("tabs.create", !t.error && t.result?.id >= 2);
  check("tabs.create refuses file:", /scheme/.test((await call("chrome.tabs.create", [{ url: "file:///etc/hosts" }])).error ?? ""));
  const nav = await call("chrome.debugger.sendCommand", [{ tabId: 1 }, "Page.navigate", { url: "file:///etc/hosts" }]);
  check("Page.navigate file: refused by host", /scheme/.test(nav.error ?? ""));
  const rm = await call("chrome.tabs.remove", [t.result.id]);
  check("tabs.remove", !rm.error && out.some((m) => m.method === "chrome.tabs.onRemoved"));
  check("isolation: no piDashboard", (await cdp(1, "Runtime.evaluate", { expression: "typeof window.piDashboard" })).result?.result?.value === "undefined");
  const hostKids = () => win.contentView.children.length, mainKids = () => mainWin.contentView.children.length;
  const h0 = hostKids();
  check("place() moves the view into the main window", host.place(1, { x: 10, y: 20, width: 400, height: 300 }) && mainKids() === 1 && hostKids() === h0 - 1);
  check("place() again only resizes (no reparent churn)", host.place(1, { x: 12, y: 22, width: 410, height: 310 }) && mainKids() === 1);
  check("place(null) returns it to the hidden window", host.place(1, null) && mainKids() === 0 && hostKids() === h0);
  check("place() on an unknown tab is refused", host.place(999, null) === false);
  host.dispose();
  // Pop out / dock through the real embedded port (window show/hide, close docks).
  const port = createEmbeddedPort(); const sent: any[] = [];
  const link = port.create((d) => sent.push(JSON.parse(d))); link.start(); await wait(300);
  const embWin = BrowserWindow.getAllWindows().find((w) => w !== win)!;
  check("embedded window starts hidden", !!embWin && !embWin.isVisible());
  check("popOut shows window", link.control!("popOut").poppedOut === true && embWin.isVisible());
  embWin.close(); await wait(200);
  check("closing the popped window docks (hides) it, link stays alive", !embWin.isDestroyed() && !embWin.isVisible());
  check("dock hides", link.control!("popOut").ok && link.control!("dock").poppedOut === false && !embWin.isVisible());
  link.dispose(); await wait(200);
  check("dispose destroys the window", embWin.isDestroyed());
  console.log("CONTRACT\\n" + results.join("\\n") + "\\nRESULT " + (failed ? "FAILED " + failed : "OK"));
  app.exit(failed ? 1 : 0);
});
`);
execFileSync(esbuild, [entry, "--bundle", "--platform=node", "--format=cjs", "--external:electron", "--outfile=" + path.join(tmp, "main.js")], { stdio: "inherit" });
fs.writeFileSync(path.join(tmp, "package.json"), '{"name":"emb-contract","main":"main.js"}');
const electron = require(path.join(root, "node_modules/electron"));
const r = spawnSync(electron, [tmp], { encoding: "utf8", timeout: 90000 });
const text = (r.stdout || "") + (r.stderr || "");
const m = text.match(/CONTRACT[\s\S]*?RESULT .*/);
console.log(m ? m[0] : text.slice(-2000));
process.exit(r.status === 0 ? 0 : 1);
