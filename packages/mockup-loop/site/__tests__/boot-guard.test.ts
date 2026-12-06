// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SRC = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), "../../src/mock-site/boot-guard.js"), "utf8");
const BASE = "http://localhost:5299/";
const CLIENT_ERROR = `${BASE}__mock/client-error`;
const HEALTH = `${BASE}__mock/health`;

type Health = { optimizer: { recentOutdated: boolean } } | "reject";
interface Harness {
  fetchMock: ReturnType<typeof vi.fn>;
  replace: ReturnType<typeof vi.fn>;
  beacons: () => Array<Record<string, unknown>>;
  settleEntry: () => void;
}

let removers: Array<() => void> = [];
let h: Harness;

/** Run the guard fresh. `health` drives the /__mock/health stub; `entry` the module-entry fetch. */
function boot(opts: { health?: Health; entry?: "pending" | "settled"; moduleEntry?: boolean } = {}): Harness {
  const { health = { optimizer: { recentOutdated: true } }, entry = "settled", moduleEntry = false } = opts;
  document.body.innerHTML = '<div id="root"></div>';
  if (moduleEntry) {
    const m = document.createElement("script");
    m.type = "module";
    m.src = `${BASE}src/main.tsx`;
    document.body.appendChild(m);
  }
  let settleEntry: () => void = () => {};
  const fetchMock = vi.fn((url: string) => {
    if (url === HEALTH) {
      return health === "reject"
        ? Promise.reject(new Error("down"))
        : Promise.resolve({ ok: true, json: () => Promise.resolve(health) });
    }
    if (url === CLIENT_ERROR) return Promise.resolve({});
    return entry === "pending" ? new Promise<void>((r) => (settleEntry = r)) : Promise.resolve({});
  });
  vi.stubGlobal("fetch", fetchMock);
  const replace = vi.fn();
  (window as unknown as Record<string, unknown>).__mockSiteReplace = replace;

  // jsdom window listeners outlive a test: track and remove them.
  const add = window.addEventListener.bind(window);
  vi.spyOn(window, "addEventListener").mockImplementation(((t: string, fn: EventListener, o?: unknown) => {
    add(t, fn, o as boolean);
    removers.push(() => window.removeEventListener(t, fn, o as boolean));
  }) as typeof window.addEventListener);

  const el = document.createElement("script");
  el.src = `${BASE}__mock/boot-guard.js`;
  document.head.appendChild(el);
  Object.defineProperty(document, "currentScript", { value: el, configurable: true });
  new Function(SRC)();
  Object.defineProperty(document, "currentScript", { value: null, configurable: true });
  (window.addEventListener as unknown as { mockRestore(): void }).mockRestore();

  return {
    fetchMock,
    replace,
    settleEntry: () => settleEntry(),
    beacons: () =>
      fetchMock.mock.calls
        .filter((c) => c[0] === CLIENT_ERROR)
        .map((c) => JSON.parse((c[1] as { body: string }).body) as Record<string, unknown>),
  };
}

const flush = async () => {
  await vi.advanceTimersByTimeAsync(0);
};
const mount = async () => {
  document.getElementById("root")?.appendChild(document.createElement("main"));
  await vi.advanceTimersByTimeAsync(300);
};
const panel = () => document.getElementById("__mock_boot_panel");
const moduleScriptError = () => {
  const s = document.createElement("script");
  s.type = "module";
  s.src = `${BASE}src/main.tsx`;
  document.body.appendChild(s);
  s.dispatchEvent(new Event("error"));
};

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState(null, "", "/");
});
afterEach(() => {
  removers.forEach((r) => r());
  removers = [];
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (window as unknown as Record<string, unknown>).__mockSiteReplace;
  document.getElementById("__mock_boot_panel")?.remove();
});

describe("boot-guard MF1: module load failure", () => {
  it("reloads once with __mock_retry=1 when health says recentOutdated", async () => {
    h = boot({ health: { optimizer: { recentOutdated: true } } });
    moduleScriptError();
    moduleScriptError();
    await flush();
    expect(h.replace).toHaveBeenCalledTimes(1);
    expect(new URL(h.replace.mock.calls[0][0]).searchParams.get("__mock_retry")).toBe("1");
    expect(panel()).toBeNull();
    expect(h.fetchMock).toHaveBeenCalledWith(HEALTH, expect.objectContaining({ cache: "no-store" }));
  });

  it("reloads once when health is unreadable", async () => {
    h = boot({ health: "reject" });
    moduleScriptError();
    await flush();
    expect(h.replace).toHaveBeenCalledTimes(1);
  });

  it("shows the panel only when health is readable and not outdated", async () => {
    h = boot({ health: { optimizer: { recentOutdated: false } } });
    moduleScriptError();
    await flush();
    expect(h.replace).not.toHaveBeenCalled();
    expect(panel()).not.toBeNull();
    expect(h.beacons()[0]).toMatchObject({ kind: "load", retry: false });
  });

  it.each([true, false])("never reloads twice: __mock_retry=1 shows the panel (outdated=%s)", async (outdated) => {
    window.history.replaceState(null, "", "/?__mock_retry=1");
    h = boot({ health: { optimizer: { recentOutdated: outdated } } });
    moduleScriptError();
    await flush();
    expect(h.replace).not.toHaveBeenCalled();
    expect(panel()).not.toBeNull();
    expect(h.beacons()[0]).toMatchObject({ kind: "load", retry: true });
  });

  it("never touches sessionStorage/localStorage", async () => {
    const ss = vi.spyOn(window, "sessionStorage", "get");
    const ls = vi.spyOn(window, "localStorage", "get");
    h = boot({ health: "reject" });
    moduleScriptError();
    await flush();
    await mount();
    expect(ss).not.toHaveBeenCalled();
    expect(ls).not.toHaveBeenCalled();
  });

  it("renders error text via textContent, never as HTML", async () => {
    h = boot();
    window.dispatchEvent(new ErrorEvent("error", { message: "<img src=x onerror=alert(1)>" }));
    await flush();
    const p = panel();
    expect(p).not.toBeNull();
    expect(p?.querySelector("img")).toBeNull();
    expect(p?.textContent).toContain("<img src=x onerror=alert(1)>");
    expect(p?.querySelectorAll("button")).toHaveLength(2);
  });
});

describe("boot-guard MF2: first-load scope", () => {
  it("(a) broken <img> after first mount: no panel, only the mounted beacon", async () => {
    h = boot();
    await mount();
    const img = document.createElement("img");
    document.body.appendChild(img);
    img.dispatchEvent(new Event("error"));
    await flush();
    expect(panel()).toBeNull();
    expect(h.beacons()).toEqual([{ kind: "mounted", message: "", retry: false }]);
  });

  it("(a') broken <img> before mount is ignored too", async () => {
    h = boot();
    const img = document.createElement("img");
    document.body.appendChild(img);
    img.dispatchEvent(new Event("error"));
    await flush();
    expect(panel()).toBeNull();
    expect(h.beacons()).toEqual([]);
  });

  it("(b) unhandledrejection after first mount does nothing", async () => {
    h = boot();
    await mount();
    const ev = new Event("unhandledrejection");
    Object.assign(ev, { reason: new Error("late") });
    window.dispatchEvent(ev);
    await flush();
    expect(panel()).toBeNull();
    expect(h.beacons().map((b) => b.kind)).toEqual(["mounted"]);
  });

  it("(c) error before first mount shows the panel and reports", async () => {
    h = boot();
    window.dispatchEvent(new ErrorEvent("error", { message: "boom" }));
    await flush();
    expect(panel()?.textContent).toContain("boom");
    expect(h.beacons()[0]).toMatchObject({ kind: "error", message: "boom" });
    expect(h.replace).not.toHaveBeenCalled();
  });

  it("(c') unhandledrejection before first mount shows the panel", async () => {
    h = boot();
    const ev = new Event("unhandledrejection");
    Object.assign(ev, { reason: new Error("nope") });
    window.dispatchEvent(ev);
    await flush();
    expect(panel()?.textContent).toContain("nope");
    expect(h.beacons()[0]).toMatchObject({ kind: "unhandledrejection" });
  });

  it("(d) <link rel=modulepreload> error takes the load-failure path", async () => {
    h = boot({ health: { optimizer: { recentOutdated: false } } });
    const link = document.createElement("link");
    link.rel = "modulepreload";
    link.href = `${BASE}chunk.js`;
    document.head.appendChild(link);
    link.dispatchEvent(new Event("error"));
    await flush();
    expect(h.fetchMock).toHaveBeenCalledWith(HEALTH, expect.objectContaining({ cache: "no-store" }));
    expect(panel()).not.toBeNull();
    link.remove();
  });

  it("vite:preloadError takes the load-failure path", async () => {
    h = boot({ health: { optimizer: { recentOutdated: true } } });
    window.dispatchEvent(new Event("vite:preloadError"));
    await flush();
    expect(h.replace).toHaveBeenCalledTimes(1);
  });

  it("(e) pending entry fetch at 10 s and 25 s: no panel", async () => {
    h = boot({ entry: "pending", moduleEntry: true });
    await vi.advanceTimersByTimeAsync(10_000);
    expect(panel()).toBeNull();
    await vi.advanceTimersByTimeAsync(15_000);
    expect(panel()).toBeNull();
  });

  it("(e') entry settling after 10 s shows the panel then, if still unmounted", async () => {
    h = boot({ entry: "pending", moduleEntry: true });
    await vi.advanceTimersByTimeAsync(12_000);
    expect(panel()).toBeNull();
    h.settleEntry();
    await flush();
    expect(panel()).not.toBeNull();
  });

  it("(f) entry settled and no mount at 10 s shows the panel", async () => {
    h = boot({ entry: "settled", moduleEntry: true });
    await vi.advanceTimersByTimeAsync(9_000);
    expect(panel()).toBeNull();
    await vi.advanceTimersByTimeAsync(1_500);
    expect(panel()).not.toBeNull();
    expect(panel()?.id).toBe("__mock_boot_panel");
  });

  it("(f') entry settled but mounted by 10 s: no panel", async () => {
    h = boot({ entry: "settled", moduleEntry: true });
    await mount();
    await vi.advanceTimersByTimeAsync(11_000);
    expect(panel()).toBeNull();
  });

  it("first mount sends exactly one {kind:'mounted'} POST; later DOM changes send nothing", async () => {
    h = boot();
    await mount();
    document.getElementById("root")?.appendChild(document.createElement("section"));
    await vi.advanceTimersByTimeAsync(1_000);
    const calls = h.fetchMock.mock.calls.filter((c) => c[0] === CLIENT_ERROR);
    expect(calls).toHaveLength(1);
    expect(calls[0][1]).toMatchObject({
      method: "POST",
      mode: "no-cors",
      keepalive: true,
      headers: { "content-type": "text/plain" },
    });
    expect(JSON.parse(calls[0][1].body)).toEqual({ kind: "mounted", message: "", retry: false });
  });

  it("mounted beacon carries retry=true on a retried load", async () => {
    window.history.replaceState(null, "", "/?__mock_retry=1");
    h = boot();
    await mount();
    expect(h.beacons()).toEqual([{ kind: "mounted", message: "", retry: true }]);
  });
});
