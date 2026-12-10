/**
 * Test-only PARENT page: the real dashboard bridge dispatcher (`createHomeBridge`) around a
 * `sandbox="allow-scripts"` iframe whose `srcdoc` is the built single-file page. Assets are
 * fetched by the parent WITH a bearer header (the paired-device model); the frame never fetches.
 * Bundled to an IIFE by the test.
 */
import { homeEnvelope, type HomeParentMessage } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import { createHomeBridge } from "../../../../client/src/lib/home/home-bridge";

declare global {
  interface Window {
    __SRCDOC__: string;
    __rejected: string[];
    __navigated: string[];
    __pushTheme(mode: "light" | "dark"): void;
    __frame: HTMLIFrameElement;
  }
}

const THEMES = {
  dark: { mode: "dark", name: "base", vars: { "--bg-primary": "#0a0a0a" } },
  light: { mode: "light", name: "base", vars: { "--bg-primary": "#ffffff" } },
} as const;

const iframe = document.createElement("iframe");
iframe.setAttribute("sandbox", "allow-scripts");
window.__frame = iframe;
window.__rejected = [];
window.__navigated = [];

const post = (msg: HomeParentMessage, transfer?: Transferable[]) => {
  iframe.contentWindow?.postMessage(homeEnvelope(msg), "*", transfer ?? []);
};

const bridge = createHomeBridge({
  dir: "/home/u/.pi/dashboard/welcome",
  selfEncodedCwd: "self",
  tier: "first-party",
  getFrameWindow: () => iframe.contentWindow,
  post,
  log: (_dir, reason) => void window.__rejected.push(reason),
  handlers: {
    onReady: () => {
      post({ type: "theme", payload: { ...THEMES.dark, vars: { ...THEMES.dark.vars } } });
      post({ type: "lang", payload: { lang: "en" } });
    },
    navigate: (to) => void window.__navigated.push(to),
    openDialog: () => {},
    spawn: () => {},
    confirmSpawn: () => {},
    applyRolePreset: () => {},
    refreshShots: () => {},
    fetchAsset: async (path) => {
      const res = await fetch(`/api/home/d1/${path}`, { headers: { Authorization: "Bearer paired-device-token" } });
      if (!res.ok) return { ok: false, error: "not-found" };
      return { ok: true, buffer: await res.arrayBuffer(), contentType: res.headers.get("content-type") ?? "application/octet-stream" };
    },
  },
});

window.addEventListener("message", (e) => bridge.handleMessage({ source: e.source, data: e.data }));
window.__pushTheme = (mode) => post({ type: "theme", payload: { ...THEMES[mode], vars: { ...THEMES[mode].vars } } });

iframe.srcdoc = window.__SRCDOC__;
document.body.appendChild(iframe);
