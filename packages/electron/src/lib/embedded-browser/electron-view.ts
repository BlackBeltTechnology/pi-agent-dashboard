/**
 * Electron adapter for `EmbeddedView`: one `WebContentsView` per tab in a
 * hardened, dedicated partition, driven by `webContents.debugger`.
 * Verified by the live contract script `scripts/embedded-browser-contract.cjs`
 * (Electron has no headless unit-test host). See change: add-electron-local-agent-browser.
 */
import type { BaseWindow, WebContentsView as WebContentsViewT } from "electron";
import { type EmbeddedView, type ViewFactory, isAllowedEmbeddedUrl } from "./extension-host.js";

export interface ElectronViewDeps {
  /** `electron` module surface used here (injected so main owns the import). */
  WebContentsView: typeof WebContentsViewT;
  /** Window that hosts the views (hidden or visible). */
  host: () => BaseWindow;
  /** The dashboard main window a view can be shown in; `null` when none. */
  mainWindow?: () => BaseWindow | null;
  partition: string;
  bounds: () => { x: number; y: number; width: number; height: number };
}

/** UA without the `Electron/x` and app-name tokens. */
function stripElectronUa(ua: string): string {
  return ua.replace(/ Electron\/\S+/, "").replace(/ [A-Za-z0-9._-]+\/\d[\d.]* (?=Chrome\/)/, " ");
}

export function createElectronViewFactory(deps: ElectronViewDeps): ViewFactory {
  return ({ url }) => {
    const view = new deps.WebContentsView({
      webPreferences: { partition: deps.partition, sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false },
    });
    const wc = view.webContents;
    wc.setUserAgent(stripElectronUa(wc.getUserAgent()));
    let parent: BaseWindow = deps.host();
    parent.contentView.addChildView(view);
    view.setBounds(deps.bounds());

    const openCbs: Array<(u: string) => void> = [];
    wc.setWindowOpenHandler((d) => {
      for (const cb of openCbs) cb(d.url);
      return { action: "deny" };
    });
    const guard = (e: { preventDefault(): void }, target: string) => {
      if (!isAllowedEmbeddedUrl(target)) e.preventDefault();
    };
    wc.on("will-navigate", guard as never);
    wc.on("will-redirect", guard as never);

    let attached = false;
    const dbg = wc.debugger;
    const ensureAttached = () => {
      if (attached || dbg.isAttached()) { attached = true; return; }
      dbg.attach("1.3");
      attached = true;
    };
    // loadURL rejects on an aborted/redirected navigation (ERR_ABORTED); the view reports load state itself.
    if (url && url !== "about:blank") void wc.loadURL(url).catch(() => undefined);
    else void wc.loadURL("about:blank").catch(() => undefined);

    return {
      getUrl: () => wc.getURL(),
      getTitle: () => wc.getTitle(),
      attach: () => {
        ensureAttached();
        // Hidden/occluded views composite no frames without this (spike 2026-10-22).
        void dbg.sendCommand("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => undefined);
      },
      detach: () => {
        if (dbg.isAttached()) dbg.detach();
        attached = false;
      },
      send: (method, params, sessionId) => {
        ensureAttached();
        return dbg.sendCommand(method, params, sessionId);
      },
      onMessage: (cb) => dbg.on("message", (_e, m, p, s) => cb(m, p as object | undefined, s || undefined)),
      onDetach: (cb) => dbg.on("detach", (_e, reason) => { attached = false; cb(reason); }),
      onOpen: (cb) => { openCbs.push(cb); },
      place: (rect) => {
        const main = rect ? deps.mainWindow?.() ?? null : null;
        const to = main && !main.isDestroyed() ? main : deps.host();
        if (to !== parent) {
          try { parent.contentView.removeChildView(view); } catch { /* parent gone */ }
          to.contentView.addChildView(view);
          parent = to;
        }
        view.setBounds(main && rect ? rect : deps.bounds());
      },
      close: () => {
        try { if (dbg.isAttached()) dbg.detach(); } catch { /* already gone */ }
        try { parent.contentView.removeChildView(view); } catch { /* ignore */ }
        if (!wc.isDestroyed()) wc.close();
      },
    } satisfies EmbeddedView;
  };
}
