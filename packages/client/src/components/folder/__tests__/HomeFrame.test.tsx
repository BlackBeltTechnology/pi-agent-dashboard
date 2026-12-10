/**
 * HomeFrame: sandbox attributes, parent-authenticated entry load ({lang}/fallback/fail-open),
 * bridge gating end to end, theme/lang/status pushes, other-tier label + spawn confirm,
 * asset verb, role-preset prefill.
 * See change: add-welcome-tutorial (home-frame-bridge, directory-home-page specs).
 */
import type { HomeStatusSnapshot } from "@blackbelt-technology/pi-dashboard-shared/home-bridge.js";
import type { HomeMarker } from "@blackbelt-technology/pi-dashboard-shared/home-marker.js";
import { takeRolesPrefill } from "@blackbelt-technology/pi-dashboard-shared/roles-prefill.js";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetHomeBridgeLog } from "../../../lib/home/home-bridge.js";
import { I18nProvider } from "../../../lib/i18n/i18n.js";
import { encodeFolderPath } from "../../../lib/util/folder-encoding.js";
import { HomeFrame, type HomeFrameProps } from "../HomeFrame.js";

const navigate = vi.fn();
vi.mock("../../../lib/nav/useTrackedNavigate.js", () => ({ useTrackedNavigate: () => navigate }));

const STATUS: HomeStatusSnapshot = {
  providersConnected: 1,
  pinnedCount: 2,
  sessionCount: 3,
  plugins: {},
  tunnel: { status: "inactive", provider: "none" },
  pairedDevices: 0,
  authConfigured: false,
  trustedHasLoopback: false,
  features: { remoteAccessSafe: true },
  models: [],
  roles: {},
};
vi.mock("../../../hooks/useHomeStatus.js", () => ({ useHomeStatus: () => STATUS }));

const CWD = "/home/u/welcome";
const MARKER: HomeMarker = { v: 1, entry: "{lang}/index.html", fallback: "en", showPrompt: false };

const fetchMock = vi.fn();
const ok = (body: string | ArrayBuffer, contentType = "text/html") =>
  new Response(typeof body === "string" ? new TextEncoder().encode(body) : body, { status: 200, headers: { "content-type": contentType } });
const notFound = () => new Response("nope", { status: 404 });

function props(over: Partial<HomeFrameProps> = {}): HomeFrameProps {
  return { cwd: CWD, dirId: "d1", marker: MARKER, firstParty: true, onSpawnSession: vi.fn(), onLoadFailed: vi.fn(), ...over };
}

async function mount(over: Partial<HomeFrameProps> = {}) {
  const p = props(over);
  const utils = render(
    <I18nProvider>
      <HomeFrame {...p} />
    </I18nProvider>,
  );
  const iframe = (await screen.findByTestId("home-frame-iframe")) as HTMLIFrameElement;
  const win = iframe.contentWindow as Window;
  const postSpy = vi.spyOn(win, "postMessage").mockImplementation(() => {});
  const send = (data: unknown, source: unknown = win) =>
    act(() => {
      window.dispatchEvent(new MessageEvent("message", { data, source: source as Window }));
    });
  const env = (type: string, payload?: unknown, extra: Record<string, unknown> = {}) => ({ pi: "home", v: 1, type, payload, ...extra });
  const posted = () => postSpy.mock.calls.map((c) => c[0] as { type: string; payload: any; id?: string });
  return { ...utils, p, iframe, win, send, env, postSpy, posted };
}

beforeEach(() => {
  navigate.mockReset();
  resetHomeBridgeLog();
  localStorage.removeItem("pi-dashboard-language");
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => ok("<html><body>hi</body></html>"));
  vi.stubGlobal("fetch", fetchMock);
  takeRolesPrefill();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("frame hosting", () => {
  it("renders the parent-fetched entry as srcdoc in a sandbox that is exactly allow-scripts", async () => {
    const { iframe } = await mount();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/home/d1/en/index.html");
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
    expect(iframe.getAttribute("sandbox")).not.toContain("allow-same-origin");
    expect(iframe.getAttribute("srcdoc")).toContain("<body>hi</body>");
    expect(iframe.hasAttribute("src")).toBe(false);
    expect(iframe.getAttribute("title")).toBeTruthy();
  });

  it("prepends the no-network meta CSP to the srcdoc (before the page, whose own text is untouched)", async () => {
    const { iframe } = await mount();
    const doc = iframe.getAttribute("srcdoc") ?? "";
    expect(doc.startsWith("<!doctype html><meta http-equiv=\"Content-Security-Policy\" content=\"default-src 'none'")).toBe(true);
    expect(doc).toContain("connect-src 'none'");
    expect(doc.endsWith("<html><body>hi</body></html>")).toBe(true);
    expect(iframe.getAttribute("sandbox")).toBe("allow-scripts");
  });

  it("resolves {lang} from the app language", async () => {
    localStorage.setItem("pi-dashboard-language", "hu");
    await mount();
    expect(fetchMock.mock.calls[0][0]).toBe("/api/home/d1/hu/index.html");
  });

  it("retries with the marker fallback when the language file is missing (404)", async () => {
    localStorage.setItem("pi-dashboard-language", "zh-CN");
    fetchMock.mockImplementationOnce(async () => notFound());
    await mount();
    expect(fetchMock.mock.calls.map((c) => c[0])).toEqual(["/api/home/d1/zh-CN/index.html", "/api/home/d1/en/index.html"]);
  });

  it("fails open (onLoadFailed) when neither the language file nor the fallback loads", async () => {
    localStorage.setItem("pi-dashboard-language", "hu");
    fetchMock.mockImplementation(async () => notFound());
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const onLoadFailed = vi.fn();
    render(
      <I18nProvider>
        <HomeFrame {...props({ onLoadFailed })} />
      </I18nProvider>,
    );
    await waitFor(() => expect(onLoadFailed).toHaveBeenCalledTimes(1));
    expect(screen.queryByTestId("home-frame-iframe")).toBeNull();
    expect(warn).toHaveBeenCalled();
  });

  it("a marker without {lang} loads its entry as is, with no fallback attempt", async () => {
    fetchMock.mockImplementation(async () => notFound());
    const onLoadFailed = vi.fn();
    render(
      <I18nProvider>
        <HomeFrame {...props({ marker: { ...MARKER, entry: "index.html" }, onLoadFailed })} />
      </I18nProvider>,
    );
    await waitFor(() => expect(onLoadFailed).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][0]).toBe("/api/home/d1/index.html");
  });

  it("renders the compact prompt only when showPrompt is set, spawning in the marker dir", async () => {
    const a = await mount();
    expect(screen.queryByTestId("home-frame-prompt")).toBeNull();
    a.unmount();
    const b = await mount({ marker: { ...MARKER, showPrompt: true } });
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "do it" } });
    fireEvent.submit(screen.getByTestId("home-frame-prompt"));
    expect(b.p.onSpawnSession).toHaveBeenCalledWith(CWD, undefined, { initialPrompt: "do it" });
  });
});

describe("trust tier presentation", () => {
  it("first-party frames carry no provenance label", async () => {
    await mount({ firstParty: true });
    expect(screen.queryByTestId("home-frame-provenance")).toBeNull();
  });

  it("other-tier frames show a persistent 'Content from <dir>' label outside the frame", async () => {
    const { iframe } = await mount({ firstParty: false });
    const label = screen.getByTestId("home-frame-provenance");
    expect(label.textContent).toContain(CWD);
    expect(label.textContent).toContain("Content from");
    expect(iframe.contains(label)).toBe(false);
  });
});

describe("bridge gating", () => {
  it("navigates for an allowlisted route from the frame's own window", async () => {
    const { send, env } = await mount();
    send(env("navigate", { to: "/settings/providers" }));
    expect(navigate).toHaveBeenCalledWith("/settings/providers");
    send(env("navigate", { to: `/folder/${encodeFolderPath(CWD)}/kb` }));
    expect(navigate).toHaveBeenLastCalledWith(`/folder/${encodeFolderPath(CWD)}/kb`);
  });

  it("ignores a valid envelope whose source is not the frame", async () => {
    const { send, env } = await mount();
    send(env("navigate", { to: "/settings" }), window);
    send(env("navigate", { to: "/settings" }), null);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("drops routes outside the allowlist, wrong versions and unknown verbs, logging once per reason", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { send, env } = await mount();
    send(env("navigate", { to: "/session/abc" }));
    send(env("navigate", { to: "/api/health" }));
    send({ pi: "home", v: 2, type: "ready" });
    send({ pi: "home", v: 2, type: "ready" });
    send(env("teleport"));
    expect(navigate).not.toHaveBeenCalled();
    const homeWarns = warn.mock.calls.filter((c) => String(c[0]).includes("[home-bridge]"));
    expect(homeWarns.map((c) => String(c[0]).split(": ").pop())).toEqual(["bad-route", "bad-version", "unknown-verb"]);
  });
});

describe("parent → frame pushes", () => {
  it("answers ready with theme, lang and (first-party) status", async () => {
    document.documentElement.style.setProperty("--bg-primary", "#123456");
    const { send, env, posted } = await mount();
    send(env("ready"));
    await waitFor(() => expect(posted().map((m) => m.type).sort()).toEqual(["lang", "status", "theme"]));
    const theme = posted().find((m) => m.type === "theme");
    expect(theme?.payload.vars["--bg-primary"]).toBe("#123456");
    expect(posted().find((m) => m.type === "lang")?.payload).toEqual({ lang: "en" });
    expect(posted().find((m) => m.type === "status")?.payload).toEqual(STATUS);
    document.documentElement.style.removeProperty("--bg-primary");
  });

  it("posts the v1 envelope with a wildcard target origin (opaque-origin frame)", async () => {
    const { send, env, postSpy } = await mount();
    send(env("ready"));
    await waitFor(() => expect(postSpy).toHaveBeenCalled());
    const [msg, target] = postSpy.mock.calls[0] as unknown as [{ pi: string; v: number; type: string }, string];
    expect(msg).toMatchObject({ pi: "home", v: 1 });
    expect(target).toBe("*");
  });

  it("other-tier frames get theme and lang but no status", async () => {
    const { send, env, posted } = await mount({ firstParty: false });
    send(env("ready"));
    await waitFor(() => expect(posted().length).toBeGreaterThanOrEqual(2));
    expect(posted().map((m) => m.type).sort()).toEqual(["lang", "theme"]);
  });

  it("pushes a live theme message when the dashboard theme changes", async () => {
    const { send, env, posted } = await mount();
    send(env("ready"));
    await waitFor(() => expect(posted().some((m) => m.type === "theme")).toBe(true));
    const before = posted().filter((m) => m.type === "theme").length;
    act(() => {
      document.documentElement.setAttribute("data-theme", "light");
    });
    await waitFor(() => expect(posted().filter((m) => m.type === "theme").length).toBe(before + 1));
    expect(posted().filter((m) => m.type === "theme").pop()?.payload.mode).toBe("light");
    document.documentElement.removeAttribute("data-theme");
  });
});

describe("first-party verbs", () => {
  it("spawns directly, defaulting cwd to the marker dir", async () => {
    const { send, env, p } = await mount();
    send(env("spawn", { prompt: "go" }));
    expect(p.onSpawnSession).toHaveBeenCalledWith(CWD, undefined, { initialPrompt: "go" });
    expect(screen.queryByTestId("home-frame-spawn-confirm")).toBeNull();
  });

  it("openDialog: pin / pairing-qr use the host hooks; providers-add / package-install navigate", async () => {
    const onOpenPinDialog = vi.fn();
    const onOpenRemoteAccessDialog = vi.fn();
    const { send, env } = await mount({ onOpenPinDialog, onOpenRemoteAccessDialog });
    send(env("openDialog", { id: "pin" }));
    send(env("openDialog", { id: "pairing-qr" }));
    send(env("openDialog", { id: "providers-add" }));
    send(env("openDialog", { id: "package-install" }));
    expect(onOpenPinDialog).toHaveBeenCalledTimes(1);
    expect(onOpenRemoteAccessDialog).toHaveBeenCalledTimes(1);
    expect(navigate).toHaveBeenNthCalledWith(1, "/settings/providers");
    expect(navigate).toHaveBeenNthCalledWith(2, "/settings/add-ons");
  });

  it("openDialog without a host hook shows a notice instead of failing silently", async () => {
    const { send, env } = await mount();
    send(env("openDialog", { id: "pin" }));
    expect((await screen.findByTestId("home-frame-notice")).textContent).toMatch(/not available/i);
  });

  it("applyRolePreset parks an UNSAVED prefill and opens Default model & roles", async () => {
    const { send, env } = await mount();
    send(env("applyRolePreset", { roles: { coding: "anthropic/claude-sonnet-4:high", fast: "openai/gpt-5-mini" } }));
    expect(navigate).toHaveBeenCalledWith("/settings/default-model");
    expect(takeRolesPrefill()).toEqual({ coding: "anthropic/claude-sonnet-4:high", fast: "openai/gpt-5-mini" });
    expect(fetchMock).toHaveBeenCalledTimes(1); // only the entry fetch: nothing was written
  });

});

describe("refreshShots / reset (first-party)", () => {
  const json = (data: unknown) => new Response(JSON.stringify({ success: true, data }), { status: 200, headers: { "content-type": "application/json" } });
  const shotCalls = () => fetchMock.mock.calls.filter((c) => String(c[0]).startsWith("/api/welcome-shots/"));
  const REFRESHED = { ok: true, lang: "en", produced: 12, skipped: 2, failed: 0, failures: [] };

  it("refresh: POSTs the app language, reports the outcome and remounts the frame so new files load", async () => {
    localStorage.setItem("pi-dashboard-language", "en");
    const { send, env, iframe } = await mount();
    fetchMock.mockImplementationOnce(async () => json(REFRESHED));
    send(env("refreshShots"));
    await waitFor(() => expect(screen.getByTestId("home-frame-notice").textContent).toMatch(/12 updated, 2 skipped, 0 failed/));
    expect(shotCalls()).toHaveLength(1);
    expect(shotCalls()[0][0]).toBe("/api/welcome-shots/refresh");
    expect(JSON.parse((shotCalls()[0][1] as RequestInit).body as string)).toEqual({ lang: "en" });
    expect((shotCalls()[0][1] as RequestInit).method).toBe("POST");
    await waitFor(() => expect((screen.getByTestId("home-frame-iframe") as HTMLIFrameElement) !== iframe).toBe(true));
  });

  it("shows a working notice while the capture runs", async () => {
    const { send, env } = await mount();
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
    send(env("refreshShots"));
    expect((await screen.findByTestId("home-frame-notice")).textContent).toMatch(/refreshing screenshots/i);
    release(json(REFRESHED));
    await waitFor(() => expect(screen.getByTestId("home-frame-notice").textContent).toMatch(/refreshed/i));
  });

  it("without a browser driver: explains why, names the fix, keeps the frame (shipped figures stay)", async () => {
    const { send, env, iframe } = await mount();
    fetchMock.mockImplementationOnce(async () => json({ ok: false, code: "no-driver", agentBrowser: false, message: "Playwright is not installed" }));
    send(env("refreshShots"));
    await waitFor(() => expect(screen.getByTestId("home-frame-notice").textContent).toMatch(/no browser driver.*playwright install chromium.*shipped screenshots stay/i));
    expect(screen.getByTestId("home-frame-iframe")).toBe(iframe);
  });

  it("agent-browser alone is named, but refreshing still needs Playwright", async () => {
    const { send, env } = await mount();
    fetchMock.mockImplementationOnce(async () => json({ ok: false, code: "no-driver", agentBrowser: true, message: "x" }));
    send(env("refreshShots"));
    await waitFor(() => expect(screen.getByTestId("home-frame-notice").textContent).toMatch(/agent-browser is installed.*needs Playwright/i));
  });

  it("no shot refreshed (all failed): says so and keeps the frame", async () => {
    const { send, env, iframe } = await mount();
    fetchMock.mockImplementationOnce(async () => json({ ...REFRESHED, produced: 0, skipped: 3, failed: 9 }));
    send(env("refreshShots"));
    await waitFor(() => expect(screen.getByTestId("home-frame-notice").textContent).toMatch(/no screenshot could be refreshed \(9 failed, 3 skipped\)/i));
    expect(screen.getByTestId("home-frame-iframe")).toBe(iframe);
  });

  it("a network or server failure is a notice, never an exception", async () => {
    const { send, env } = await mount();
    fetchMock.mockImplementationOnce(async () => {
      throw new Error("offline");
    });
    send(env("refreshShots"));
    await waitFor(() => expect(screen.getByTestId("home-frame-notice").textContent).toMatch(/could not be refreshed: offline/i));
  });

  it("reset: POSTs /reset (payload {reset:true}), reports the restored files and remounts the frame", async () => {
    const { send, env, iframe } = await mount();
    fetchMock.mockImplementationOnce(async () => json({ ok: true, restored: true, files: 24 }));
    send(env("refreshShots", { reset: true }));
    await waitFor(() => expect(screen.getByTestId("home-frame-notice").textContent).toMatch(/shipped screenshots restored \(24 files\)/i));
    expect(shotCalls().map((c) => c[0])).toEqual(["/api/welcome-shots/reset"]);
    await waitFor(() => expect((screen.getByTestId("home-frame-iframe") as HTMLIFrameElement) !== iframe).toBe(true));
  });

  it("is single-flight: a second request while one runs does nothing", async () => {
    const { send, env } = await mount();
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((r) => (release = r)));
    send(env("refreshShots"));
    send(env("refreshShots"));
    send(env("refreshShots", { reset: true }));
    await waitFor(() => expect(shotCalls()).toHaveLength(1));
    release(json(REFRESHED));
    await waitFor(() => expect(screen.getByTestId("home-frame-notice").textContent).toMatch(/refreshed/i));
  });
});

describe("other-tier verbs", () => {
  it("spawn asks for confirmation showing the full prompt and spawns only on confirm", async () => {
    const { send, env, p } = await mount({ firstParty: false });
    send(env("spawn", { prompt: "rm -rf /tmp/everything" }));
    const dialog = await screen.findByTestId("home-frame-spawn-confirm");
    expect(dialog.textContent).toContain("rm -rf /tmp/everything");
    expect(p.onSpawnSession).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /start session/i }));
    expect(p.onSpawnSession).toHaveBeenCalledWith(CWD, undefined, { initialPrompt: "rm -rf /tmp/everything" });
    await waitFor(() => expect(screen.queryByTestId("home-frame-spawn-confirm")).toBeNull());
  });

  it("one pending confirm per frame: a second spawn while it is open is dropped (logged once), the shown prompt is what runs", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { send, env, p } = await mount({ firstParty: false });
    send(env("spawn", { prompt: "first prompt" }));
    await screen.findByTestId("home-frame-spawn-confirm");
    send(env("spawn", { prompt: "swapped prompt" }));
    send(env("spawn", { prompt: "swapped again" }));
    expect(screen.getByTestId("home-frame-spawn-prompt").textContent).toBe("first prompt");
    expect(warn.mock.calls.filter((c) => String(c[0]).includes("new-session request")).length).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: /start session/i }));
    expect(p.onSpawnSession).toHaveBeenCalledTimes(1);
    expect(p.onSpawnSession).toHaveBeenCalledWith(CWD, undefined, { initialPrompt: "first prompt" });
    await waitFor(() => expect(screen.queryByTestId("home-frame-spawn-confirm")).toBeNull());
    // Once resolved, the next request is accepted again.
    send(env("spawn", { prompt: "next" }));
    expect((await screen.findByTestId("home-frame-spawn-prompt")).textContent).toBe("next");
  });

  it("shows the character and line count of the exact prompt", async () => {
    const { send, env } = await mount({ firstParty: false });
    send(env("spawn", { prompt: "ab\ncd\nef" }));
    const stats = await screen.findByTestId("home-frame-spawn-stats");
    expect(stats.textContent).toContain("8");
    expect(stats.textContent).toContain("3");
  });

  it("refuses a prompt with bidi / zero-width control characters (no dialog)", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { send, env, p } = await mount({ firstParty: false });
    send(env("spawn", { prompt: "safe\u202Egnp.exe" }));
    send(env("spawn", { prompt: "zero\u200Bwidth" }));
    expect(screen.queryByTestId("home-frame-spawn-confirm")).toBeNull();
    expect(p.onSpawnSession).not.toHaveBeenCalled();
  });

  it("cancelling the confirm (button or ESC) never spawns", async () => {
    const { send, env, p } = await mount({ firstParty: false });
    send(env("spawn", { prompt: "x" }));
    await screen.findByTestId("home-frame-spawn-confirm");
    fireEvent.click(screen.getByRole("button", { name: /cancel/i }));
    await waitFor(() => expect(screen.queryByTestId("home-frame-spawn-confirm")).toBeNull());
    send(env("spawn", { prompt: "y" }));
    await screen.findByTestId("home-frame-spawn-confirm");
    fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
    await waitFor(() => expect(screen.queryByTestId("home-frame-spawn-confirm")).toBeNull());
    expect(p.onSpawnSession).not.toHaveBeenCalled();
  });

  it("refuses openDialog / applyRolePreset / refreshShots", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const onOpenPinDialog = vi.fn();
    const { send, env } = await mount({ firstParty: false, onOpenPinDialog });
    send(env("openDialog", { id: "pin" }));
    send(env("applyRolePreset", { roles: { coding: "a/b" } }));
    send(env("refreshShots"));
    send(env("refreshShots", { reset: true }));
    expect(onOpenPinDialog).not.toHaveBeenCalled();
    expect(fetchMock.mock.calls.some((c) => String(c[0]).startsWith("/api/welcome-shots/"))).toBe(false);
    expect(navigate).not.toHaveBeenCalled();
    expect(takeRolesPrefill()).toBeNull();
  });
});

describe("asset verb", () => {
  it("fetches a confined path with the parent's fetch and transfers the ArrayBuffer", async () => {
    const bytes = new Uint8Array([1, 2, 3, 4]).buffer;
    const { send, env, postSpy } = await mount();
    fetchMock.mockImplementationOnce(async () => ok(bytes, "image/webp"));
    send(env("asset", { path: "shots/en/light/a b.webp" }, { id: "a1" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(fetchMock.mock.calls[1][0]).toBe("/api/home/d1/shots/en/light/a%20b.webp");
    await waitFor(() => expect(postSpy.mock.calls.some((c) => (c[0] as any).type === "assetResult")).toBe(true));
    const call = postSpy.mock.calls.find((c) => (c[0] as any).type === "assetResult") as unknown as [any, string, Transferable[]];
    expect(call[0]).toMatchObject({ id: "a1", payload: { ok: true, path: "shots/en/light/a b.webp", contentType: "image/webp" } });
    expect(new Uint8Array(call[0].payload.buffer)).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(call[2]).toEqual([call[0].payload.buffer]);
  });

  it("refuses traversal paths without issuing a request", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { send, env } = await mount();
    for (const path of ["../../.pi/agent/auth.json", "/etc/passwd", "a\\b", "%2e%2e/x", "https://evil/x", ".env", ".git/config", ".pi/home.json", "node_modules/x/y.js", "package.json", "src/secret.ts", "zh-CN/index.html"]) {
      send(env("asset", { path }, { id: "x" }));
    }
    expect(fetchMock).toHaveBeenCalledTimes(1); // the entry only
  });

  it("another language's subtree is not served; the current entry's subtree and shots/ are", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const { send, env } = await mount();
    send(env("asset", { path: "hu/index.html" }, { id: "x" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    send(env("asset", { path: "en/chunks/a.js" }, { id: "y" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });

  it("reports a missing asset to the frame as ok:false", async () => {
    const { send, env, postSpy } = await mount();
    fetchMock.mockImplementationOnce(async () => notFound());
    send(env("asset", { path: "en/gone.webp" }, { id: "g" }));
    await waitFor(() => expect(postSpy.mock.calls.some((c) => (c[0] as any).type === "assetResult")).toBe(true));
    const msg = postSpy.mock.calls.find((c) => (c[0] as any).type === "assetResult")?.[0] as any;
    expect(msg.payload).toMatchObject({ ok: false, error: "not-found" });
  });
});
