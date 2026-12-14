/**
 * Electron wiring for the operator browser host: binds the Electron-free
 * `createBrowserHost` to `ipcMain`, `safeStorage`, `dialog` (closable via
 * `signal`), `app.getPath("userData")` and the shared safe `spawn`; installs the
 * "Browser relay → Revoke all" menu hook. `main.ts` calls `startBrowserHost`
 * once and `attachWindow(mainWindow)` for every main window it creates.
 *
 * All logic lives in `ipc.ts` / `identity.ts` / `shim.ts` / `consent.ts` /
 * `tokens.ts` / `tee.ts`; this file only binds them to Electron objects.
 *
 * See change: add-operator-browser-relay (D1, D7, D9).
 */
import os from "node:os";
import { spawn } from "@blackbelt-technology/pi-dashboard-shared/platform/exec.js";
import { EMBEDDED_BROWSER_PROFILE } from "@blackbelt-technology/pi-dashboard-shared/browser-host-ipc.js";
import { app, BrowserWindow, dialog, ipcMain, safeStorage, WebContentsView } from "electron";
import type { SenderEventLike } from "../ipc-trust.js";
import { setRevokeAllHook } from "./consent.js";
import { createChromePort } from "./identity.js";
import { createElectronViewFactory } from "../embedded-browser/electron-view.js";
import { EmbeddedExtensionHost } from "../embedded-browser/extension-host.js";
import { type BrowserHost, createBrowserHost, type EmbeddedPort, type IpcMainPort } from "./ipc.js";

/** Profile id the embedded browser is offered under (satisfies the host's profile-name bounds). */
export const EMBEDDED_PROFILE = EMBEDDED_BROWSER_PROFILE;

/**
 * The embedded browser: one hidden window per link hosting `WebContentsView`s in a
 * dedicated partition. Frames flow via the extension wire (focus emulation keeps a
 * hidden view compositing). See change: add-electron-local-agent-browser.
 */
export function createEmbeddedPort(getMainWindow: () => BrowserWindow | null = () => null): EmbeddedPort {
  return {
    profileDirectory: EMBEDDED_PROFILE,
    label: "Electron (embedded browser)",
    create: (send) => {
      const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
      const host = new EmbeddedExtensionHost({
        send,
        createView: createElectronViewFactory({ WebContentsView, host: () => win, mainWindow: getMainWindow, partition: "persist:agent-embedded", bounds: () => ({ x: 0, y: 0, width: 1280, height: 800 }) }),
      });
      // The window is the operator's "pop out": closing it docks (hides) it while the link lives.
      let alive = true;
      win.on("close", (e) => {
        if (!alive) return;
        e.preventDefault();
        win.hide();
      });
      return {
        place: (tabId, rect) => {
          const main = getMainWindow();
          const zoom = main && !main.isDestroyed() ? main.webContents.getZoomFactor() : 1;
          const scaled = rect ? { x: Math.round(rect.x * zoom), y: Math.round(rect.y * zoom), width: Math.round(rect.width * zoom), height: Math.round(rect.height * zoom) } : null;
          return host.place(tabId, scaled);
        },
        control: (action) => {
          if (action === "popOut") {
            win.show();
            win.focus();
            return { ok: true, poppedOut: true };
          }
          win.hide();
          return { ok: true, poppedOut: false };
        },
        start: () => host.start(),
        handleMessage: (d) => host.handleMessage(d),
        dispose: () => {
          alive = false;
          host.dispose();
          if (!win.isDestroyed()) win.destroy();
        },
      };
    },
  };
}

export interface BrowserHostMainOptions {
  getMainWindow: () => BrowserWindow | null;
  /** Sender-frame trust: the local loading page or the loopback origin on the configured port. */
  isTrustedSender: (event: SenderEventLike) => boolean;
  log: (line: string) => void;
}

export function startBrowserHost(opts: BrowserHostMainOptions): BrowserHost {
  const host = createBrowserHost({
    ipcMain: ipcMain as unknown as IpcMainPort,
    isTrustedSender: opts.isTrustedSender,
    dir: app.getPath("userData"),
    crypto: safeStorage,
    platform: process.platform,
    hostLabel: () => os.hostname(),
    chrome: createChromePort(),
    dialog: {
      show: async (o, signal) => {
        const parent = opts.getMainWindow();
        const options = { type: "question" as const, title: "Browser relay", noLink: true, signal, ...o };
        const { response } = parent && !parent.isDestroyed() ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options);
        return response;
      },
    },
    launch: (cmd, args) => {
      // Detached fire-and-forget (Chrome outlives the request); a failed launch surfaces as the
      // server's handshake timeout, same as the dashboard-host path.
      const child = spawn(cmd, args, { windowsHide: true, detached: true, shell: false, stdio: "ignore" });
      child.on("error", (e: Error) => opts.log(`[browser-host] chrome launch error: ${e.message}`));
      child.unref();
    },
    embedded: createEmbeddedPort(opts.getMainWindow),
    log: opts.log,
  });

  setRevokeAllHook(() => {
    const n = host.revokeAll();
    dialog
      .showMessageBox({
        type: "info",
        title: "Browser relay",
        message: n > 0 ? "Stored browser-relay consents removed" : "No stored browser-relay consents",
        detail: n > 0 ? "The next agent connect to each profile will ask again. Instances that are already connected stay open." : undefined,
        buttons: ["OK"],
      })
      .catch(() => {});
  });
  return host;
}
