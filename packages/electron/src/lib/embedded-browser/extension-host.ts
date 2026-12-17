/**
 * Embedded browser host: speaks the Playwright Chrome Extension protocol v2
 * (`chrome.debugger.*` / `chrome.tabs.*` commands and events) on behalf of
 * Electron `WebContentsView`s, so the server's existing relay (`BrowserModel`
 * does all `Target.*` emulation) treats Electron as "the extension". No CDP
 * target emulation is needed here.
 *
 * Wire: server -> host `{id, method, params[]}`; host -> server `{id, result}` |
 * `{id, error: string}` and events `{method, params[]}`.
 *
 * Imports nothing from electron. The Electron adapter implements `EmbeddedView`.
 * See change: add-electron-local-agent-browser.
 */

export interface EmbeddedView {
  getUrl(): string;
  getTitle(): string;
  attach(): void;
  detach(): void;
  send(method: string, params?: object, sessionId?: string): Promise<unknown>;
  onMessage(cb: (method: string, params: object | undefined, sessionId?: string) => void): void;
  onDetach(cb: (reason: string) => void): void;
  /** `window.open` / `target=_blank` request (already denied natively). */
  onOpen(cb: (url: string) => void): void;
  close(): void;
  /** Show this view natively over `rect` of the main window (its DIPs), or `null` = back to the hidden window. */
  place?(rect: { x: number; y: number; width: number; height: number } | null): void;
}

export type ViewFactory = (opts: { url: string; openerTabId?: number }) => EmbeddedView;

export interface EmbeddedExtensionHostDeps {
  createView: ViewFactory;
  /** Sends one wire string to the server. */
  send: (data: string) => void;
}

const WINDOW_ID = 1;
const ALLOWED_SCHEMES = new Set(["http:", "https:", "about:"]);

/** True for http, https and about: only. */
export function isAllowedEmbeddedUrl(url: string): boolean {
  try {
    return ALLOWED_SCHEMES.has(new URL(url).protocol);
  } catch {
    return false;
  }
}

interface TabState {
  id: number;
  view: EmbeddedView;
  openerTabId?: number;
  /** URL requested at creation; `getUrl()` is empty until the first commit. */
  initialUrl: string;
}

export class EmbeddedExtensionHost {
  private readonly tabs = new Map<number, TabState>();
  private nextId = 1;
  private disposed = false;

  private readonly deps: EmbeddedExtensionHostDeps;

  constructor(deps: EmbeddedExtensionHostDeps) {
    this.deps = deps;
  }

  /** Initial handshake: one blank tab, then `extension.initialized`. */
  start(): void {
    const tab = this.openTab({ url: "about:blank" });
    this.event("chrome.tabs.onCreated", [this.tabInfo(tab, true)]);
    this.event("extension.initialized", []);
  }

  /** Move a tab's view over the pane (`rect`) or back; `false` when the tab or the view cannot be placed. */
  place(tabId: number, rect: { x: number; y: number; width: number; height: number } | null): boolean {
    const t = this.tabs.get(tabId);
    if (!t?.view.place) return false;
    t.view.place(rect);
    return true;
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.tabs.values()) t.view.close();
    this.tabs.clear();
  }

  handleMessage(raw: string): void {
    if (this.disposed) return;
    let msg: { id?: number; method?: string; params?: unknown[] };
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }
    if (typeof msg.id !== "number" || typeof msg.method !== "string") return;
    const id = msg.id;
    this.dispatch(msg.method, Array.isArray(msg.params) ? msg.params : []).then(
      (result) => !this.disposed && this.deps.send(JSON.stringify({ id, result })),
      (err: unknown) => !this.disposed && this.deps.send(JSON.stringify({ id, error: err instanceof Error ? err.message : String(err) })),
    );
  }

  private async dispatch(method: string, p: unknown[]): Promise<unknown> {
    switch (method) {
      case "chrome.debugger.attach":
        this.tab(p[0]).view.attach();
        return undefined;
      case "chrome.debugger.detach":
        this.tab(p[0]).view.detach();
        return undefined;
      case "chrome.debugger.sendCommand": {
        const target = p[0] as { tabId?: number; sessionId?: string };
        // Defence in depth: CDP navigation bypasses `will-navigate`, and the
        // server deny-list is not the only line of defence for an in-process browser.
        const navUrl = (p[2] as { url?: unknown } | undefined)?.url;
        if ((p[1] === "Page.navigate" || p[1] === "Target.createTarget") && typeof navUrl === "string" && !isAllowedEmbeddedUrl(navUrl)) {
          throw new Error(`Refused URL scheme: ${navUrl}`);
        }
        return this.tab(target).view.send(p[1] as string, p[2] as object | undefined, target.sessionId);
      }
      case "chrome.tabs.create": {
        const props = (p[0] ?? {}) as { url?: string; openerTabId?: number };
        const url = props.url ?? "about:blank";
        if (!isAllowedEmbeddedUrl(url)) throw new Error(`Refused URL scheme: ${url}`);
        const tab = this.openTab({ url, openerTabId: props.openerTabId });
        const info = this.tabInfo(tab, true);
        queueMicrotask(() => this.event("chrome.tabs.onCreated", [info]));
        return info;
      }
      case "chrome.tabs.remove": {
        const ids = Array.isArray(p[0]) ? (p[0] as number[]) : [p[0] as number];
        for (const tid of ids) this.removeTab(tid);
        return undefined;
      }
      default:
        throw new Error(`Unsupported method: ${method}`);
    }
  }

  private tab(target: unknown): TabState {
    const tabId = (target as { tabId?: number } | undefined)?.tabId;
    const t = tabId === undefined ? undefined : this.tabs.get(tabId);
    if (!t) throw new Error(`No tab with id: ${tabId}`);
    return t;
  }

  private openTab(opts: { url: string; openerTabId?: number }): TabState {
    const id = this.nextId++;
    const view = this.deps.createView(opts);
    const tab: TabState = { id, view, openerTabId: opts.openerTabId, initialUrl: opts.url };
    this.tabs.set(id, tab);
    view.onMessage((method, params, sessionId) => {
      this.event("chrome.debugger.onEvent", [sessionId ? { tabId: id, sessionId } : { tabId: id }, method, params]);
    });
    view.onDetach((reason) => this.event("chrome.debugger.onDetach", [{ tabId: id }, reason]));
    view.onOpen((url) => {
      if (!isAllowedEmbeddedUrl(url)) return;
      const child = this.openTab({ url, openerTabId: id });
      this.event("chrome.tabs.onCreated", [this.tabInfo(child, false)]);
    });
    return tab;
  }

  private removeTab(id: number): void {
    const t = this.tabs.get(id);
    if (!t) return;
    this.tabs.delete(id);
    t.view.close();
    this.event("chrome.tabs.onRemoved", [id, { windowId: WINDOW_ID, isWindowClosing: false }]);
  }

  private tabInfo(t: TabState, active: boolean) {
    return {
      id: t.id,
      index: [...this.tabs.keys()].indexOf(t.id),
      windowId: WINDOW_ID,
      ...(t.openerTabId !== undefined ? { openerTabId: t.openerTabId } : {}),
      url: t.view.getUrl() || t.initialUrl,
      title: t.view.getTitle(),
      active,
      pinned: false,
    };
  }

  private event(method: string, params: unknown[]): void {
    if (!this.disposed) this.deps.send(JSON.stringify({ method, params }));
  }
}
