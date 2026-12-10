/**
 * Security & access › Folder access over the real `SettingsPanel`, and Folder settings › Folder access.
 * See change: redesign-settings-ux-and-onboarding (task 13.4; 19.93–19.99, 19.122, 19.152, 19.154).
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearGrantChannel, setGrantChannel } from "../../../lib/access-grants/grant-channel.js";
import { yoloStatus } from "../../../lib/access-grants/yolo-status.js";
import { FolderAccessPage } from "../pages/FolderAccessPage.js";
import { FolderScopeProvider } from "../pages/folder-scope.js";
import { SettingsPanel } from "../SettingsPanel.js";

vi.mock("../../../hooks/usePackageOperations.js", () => ({ usePackageOperations: () => ({ install: vi.fn(), remove: vi.fn(), update: vi.fn(), statusFor: () => "idle", messageFor: () => "" }) }));
vi.mock("../../../hooks/useAddonIssues.js", () => ({ useAddonIssues: () => ({ count: 0 }) }));

const DASH = "/Users/me/Projects/pi-agent-dashboard";
const base = {
  port: 8000, piPort: 9999, autoStart: true, autoShutdown: true, shutdownIdleSeconds: 300, spawnStrategy: "headless", dashboardName: "",
  bindHost: "127.0.0.1", tunnel: { enabled: false }, devBuildOnReload: false, network: { trustMode: "pair", trustModeOrigin: "operator" },
  memoryLimits: { maxEventsPerSession: 200, maxStringFieldSize: 4000, maxWsBufferBytes: 4194304 },
};
const snapshot = () => ({
  pathGrants: [
    { subject: DASH, scope: "project", grantedAt: "2026-11-28T10:00:00Z", origin: "s1" },
    { subject: DASH, scope: "project", grantedAt: "2026-11-28T10:00:00Z", origin: "s1", mode: "write" },
    { subject: "/Users/me/dotfiles", scope: "project", grantedAt: "2026-11-12T10:00:00Z", origin: "s2" },
  ],
  worktreeTrust: [DASH], kbTrust: [{ hash: "h1", subject: "/Users/me/Notes/kb" }], projectTrust: [], trustedNetworks: [], bypassHosts: [],
  corsOrigins: ["https://dash.dana-home.example"], pinnedDirectories: [], previewEgress: [{ project: "/p", origin: "https://cdn.tailwindcss.com" }],
});
const promptsView = () => ({
  prompting: { enabled: true, killSwitch: false, hostGateMode: "enforce", blockers: [] },
  pending: [], verdicts: [], refusals: [],
  yolo: { available: true, durationsMinutes: [15, 30, 60], session: null },
});
const trustView = () => ({
  available: true, agentDir: "/Users/me/.pi/agent", piEntries: [], sourcesNotInstalled: [],
  config: { enabled: true, coverInteractive: false, liveQuery: true, sources: { worktreeInit: true, workflow: true, pinned: true, folderWorkspaces: true, accessGrants: false, yolo: true } },
  effective: [{ folder: DASH, sourceKind: "pinned", sourceLabel: "Pinned folder", coversSubfolders: true }],
  ignored: [{ sourceKind: "accessGrants", sourceLabel: "Access grant", folder: "/private/tmp", choice: null, byDefault: false, confirms: false, reason: "forbidden-folder", reasonLabel: "pi never trusts this folder" }],
  entries: [],
});

let config: Record<string, unknown>;
let snap: ReturnType<typeof snapshot>;
let prompts: ReturnType<typeof promptsView>;
let trust: ReturnType<typeof trustView>;
let provisions: unknown[];
let calls: { method: string; url: string; body?: any }[];
const ok = (data: unknown) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(data) });
const done = () => ok({ success: true });

beforeEach(() => {
  calls = [];
  config = { ...base };
  snap = snapshot();
  prompts = promptsView();
  trust = trustView();
  provisions = [];
  window.localStorage.clear();
  yoloStatus.publish({ available: true, durationsMinutes: [15, 30, 60], session: null });
  vi.stubGlobal("fetch", vi.fn((url: string, init?: any) => {
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, url, body });
    if (url.startsWith("/api/config") && method === "PUT") return done();
    if (url === "/api/config") return ok({ success: true, data: config });
    if (url.includes("/api/health")) return ok({ ok: true });
    if (url.startsWith("/api/access/grants") && method === "GET") return ok({ success: true, data: snap });
    if (url.startsWith("/api/access/prompts") && method === "GET") return ok({ success: true, data: prompts });
    if (url.startsWith("/api/access/yolo/roots")) return ok({ success: true, data: { roots: [DASH, "/Users/me/Projects"] } });
    if (url === "/api/access/yolo" && method === "POST") {
      const session = { source: "operator", activatedAt: Date.now(), expiresAt: Date.now() + body.durationMinutes * 60_000, unscoped: !!body.unscoped, roots: body.root ? [{ path: body.root, addedAt: Date.now() }] : [] };
      prompts.yolo.session = session as never;
      return ok({ success: true, data: { added: false, session } });
    }
    if (url === "/api/access/yolo" && method === "DELETE") { prompts.yolo.session = null; return done(); }
    if (url === "/api/access/provision") return ok({ success: true, data: { requests: provisions } });
    if (url.startsWith("/api/access/provision/") || url.startsWith("/api/access/refusals") || url.startsWith("/api/access/prompts/")) return done();
    if (url.startsWith("/api/access/pi-trust/choice")) return done();
    if (url === "/api/access/pi-trust") return ok({ success: true, data: trust });
    if (url.startsWith("/api/access/") && method === "DELETE") return done();
    if (url.includes("/api/network-interfaces")) return ok({ success: true, data: [] });
    if (url.endsWith("/api/plugins")) return ok({ success: true, plugins: [] });
    return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve(null) });
  }));
});
afterEach(() => { cleanup(); clearGrantChannel(); vi.unstubAllGlobals(); vi.useRealTimers(); });

async function open() {
  window.history.replaceState({}, "", "/settings/folder-access");
  render(<SettingsPanel selectedCwd={DASH} />);
  await screen.findByTestId("grants");
  await screen.findByTestId("grant-pi-agent-dashboard");
}
const sentTo = (method: string, prefix: string) => calls.filter((c) => c.method === method && c.url.startsWith(prefix));
const menu = async (row: HTMLElement) => { fireEvent.click(within(row).getByRole("button", { name: /more|actions|menu/i })); };

describe("AE93 Stop asking on Folder access", () => {
  it("AE93: Where starts on the project, Every folder warns, Start shows the countdown at 15:00", async () => {
    await open();
    const where = await screen.findByTestId("yolo-where");
    await waitFor(() => expect(where.textContent).toContain("pi-agent-dashboard"));
    fireEvent.click(where);
    expect(screen.getAllByTestId("yolo-where-option")[0].getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("yolo-where-every"));
    expect(screen.getByTestId("yolo-start-note").textContent).toContain("Every folder pi can reach stops asking until the time ends.");
    fireEvent.click(where);
    fireEvent.click(screen.getAllByTestId("yolo-where-option")[0]);
    fireEvent.click(screen.getByTestId("yolo-go"));
    const row = await screen.findByTestId("yolo-running");
    expect(row.textContent).toContain("Not asking in pi-agent-dashboard");
    expect(row.textContent).toContain("15:00");
    expect(within(row).getByText("Stop now")).toBeTruthy();
    expect(sentTo("POST", "/api/access/yolo")[0].body).toMatchObject({ durationMinutes: 15, root: DASH });
    expect(within(row).queryByText(/Add 15 minutes/)).toBeNull();
  });
  it("AE93: Stop now ends it and the start controls return", async () => {
    await open();
    await waitFor(() => expect(screen.getByTestId("yolo-where").textContent).toContain("pi-agent-dashboard"));
    fireEvent.click(screen.getByTestId("yolo-go"));
    fireEvent.click(await screen.findByTestId("yolo-stop"));
    await waitFor(() => expect(screen.queryByTestId("yolo-running")).toBeNull());
    expect(sentTo("DELETE", "/api/access/yolo")).toHaveLength(1);
    expect(screen.getByTestId("yolo-go")).toBeTruthy();
  });
});

describe("AE152 Stop asking always ends by itself", () => {
  it("AE152: after 15:00 the section is back to the start controls with no stop request", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
    const now = Date.now();
    yoloStatus.publish({ available: true, durationsMinutes: [15, 30, 60], session: { source: "operator", activatedAt: now, expiresAt: now + 15 * 60_000, unscoped: false, roots: [{ path: DASH, addedAt: now }] } });
    const { StopAskingSection } = await import("../pages/StopAskingSection.js");
    const { YoloComposerStrip } = await import("../../access-grant/YoloIndicators.js");
    render(<><YoloComposerStrip cwd={DASH} /><StopAskingSection base={DASH} durations={[15, 30, 60]} available /></>);
    expect(screen.getByTestId("yolo-running").textContent).toContain("15:00");
    expect(screen.getByTestId("yolo-composer-strip")).toBeTruthy();
    await act(async () => { vi.advanceTimersByTime(15 * 60_000 + 1500); });
    expect(screen.queryByTestId("yolo-running")).toBeNull();
    expect(screen.queryByTestId("yolo-composer-strip")).toBeNull();
    expect(screen.getByTestId("yolo-go")).toBeTruthy();
    expect(sentTo("DELETE", "/api/access/yolo")).toHaveLength(0);
  });
});

describe("AE94 Folder settings fixes Where", () => {
  it("AE94: no Where select; one folder's rows; no Waiting for you / Advanced; running row says Not asking in the folder", async () => {
    render(<FolderScopeProvider value={{ cwd: DASH, name: "pi-agent-dashboard" }}><FolderAccessPage /></FolderScopeProvider>);
    await screen.findByTestId("grant-pi-agent-dashboard");
    expect(screen.queryByLabelText("Where")).toBeNull();
    expect(screen.queryByTestId("grant-dotfiles")).toBeNull();
    expect(screen.queryByTestId("requests")).toBeNull();
    expect(screen.queryByTestId("settings-advanced")).toBeNull();
    expect(screen.queryByTestId("others")).toBeNull();
    await waitFor(() => expect(screen.getByLabelText("For how long")).toBeTruthy());
    fireEvent.change(screen.getByLabelText("For how long"), { target: { value: "30" } });
    fireEvent.click(screen.getByTestId("yolo-go"));
    const row = await screen.findByTestId("yolo-running");
    expect(row.textContent).toContain("Not asking in pi-agent-dashboard");
    expect(sentTo("POST", "/api/access/yolo")[0].body).toMatchObject({ durationMinutes: 30, root: DASH });
    expect(screen.queryByText(/Add 15 minutes/)).toBeNull();
  });
});

describe("AE95 Folder rows", () => {
  it("AE95: one meta line; Remove confirms and Cancel keeps; Change to read only revokes only the write grant", async () => {
    await open();
    const dot = screen.getByTestId("grant-dotfiles");
    expect(dot.textContent).toContain("Read only");
    await menu(dot);
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("Remove access to dotfiles?");
    expect(screen.getByRole("alertdialog").textContent).toContain("pi will ask again the next time it needs files there.");
    fireEvent.click(screen.getByText("Cancel"));
    expect(sentTo("DELETE", "/api/access/grants")).toHaveLength(0);
    expect(screen.getByTestId("grant-dotfiles")).toBeTruthy();

    const dash = screen.getByTestId("grant-pi-agent-dashboard");
    expect(dash.textContent).toContain("Read & edit");
    await menu(dash);
    fireEvent.click(screen.getByRole("menuitem", { name: "Change to read only" }));
    await waitFor(() => expect(sentTo("DELETE", "/api/access/grants")).toHaveLength(1));
    expect(sentTo("DELETE", "/api/access/grants")[0].body).toMatchObject({ subject: DASH, mode: "write" });
  });
  it("AE95: no Add folder and no widening action", async () => {
    await open();
    expect(screen.queryByText(/Add folder/i)).toBeNull();
    expect(screen.queryByText(/Change to read & edit/i)).toBeNull();
  });
  it("AE95: empty list says what happens next", async () => {
    snap.pathGrants = [];
    window.history.replaceState({}, "", "/settings/folder-access");
    render(<SettingsPanel selectedCwd={DASH} />);
    expect((await screen.findByTestId("grants-empty")).textContent).toBe("No folder yet. pi asks the first time it needs one.");
  });
});

describe("AE96 Waiting for you", () => {
  const request = (n: number) => ({
    requestId: `r${n}`, status: "pending", projectRoot: "/Users/me/Projects/pi-kb-indexer", createdAt: Date.now() - 12 * 60_000, expiresAt: Date.now() + 600_000, remote: [],
    lines: [
      { lineId: `l${n}a`, path: "/Users/me/Projects/pi-agent-dashboard", why: "read", classification: "grantable", projectRoot: true },
      { lineId: `l${n}b`, path: "/Users/me/.cache/pi-kb", why: "cache", classification: "grantable" },
    ],
  });
  it("AE96: Review lists lines with nothing preselected; a project-root line shows Trust this folder off; the request settles once every line has an answer", async () => {
    setGrantChannel("cap");
    provisions = [request(1)];
    await open();
    const row = await screen.findByTestId("request-row");
    expect(row.textContent).toContain("pi-kb-indexer wants 2 folders");
    fireEvent.click(within(row).getByTestId("request-review"));
    expect(screen.getByTestId("request-line-l1a").textContent).toContain("pi-agent-dashboard");
    expect((within(screen.getByTestId("request-line-l1a")).getByRole("switch", { name: "Trust this folder" }) as HTMLElement).getAttribute("aria-checked")).toBe("false");
    expect(within(screen.getByTestId("request-line-l1b")).queryByRole("switch")).toBeNull();
    fireEvent.click(screen.getByTestId("request-allow-l1a"));
    expect(sentTo("POST", "/api/access/provision/r1/settle")).toHaveLength(0);
    expect(screen.getByTestId("request-line-l1b")).toBeTruthy();
    fireEvent.click(within(screen.getByTestId("request-line-l1b")).getByRole("button", { name: /more|actions|menu/i }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Skip this folder" }));
    await waitFor(() => expect(sentTo("POST", "/api/access/provision/r1/settle")).toHaveLength(1));
    expect(sentTo("POST", "/api/access/provision/r1/settle")[0].body.lines).toEqual([{ lineId: "l1a", verdict: "approve", piTrust: false }, { lineId: "l1b", verdict: "reject" }]);
  });
  it("AE96: ⋮ Deny all dismisses every request", async () => {
    setGrantChannel("cap");
    provisions = [request(1), request(2), request(3)];
    await open();
    const rows = await screen.findAllByTestId("request-row");
    expect(rows).toHaveLength(3);
    await menu(rows[0]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Deny all" }));
    await waitFor(() => expect(sentTo("POST", "/api/access/provision/dismiss-all")).toHaveLength(1));
  });
  it("AE96: read-only without a capability says why", async () => {
    provisions = [request(1)];
    await open();
    await screen.findByTestId("request-row");
    expect(screen.getByTestId("requests-readonly")).toBeTruthy();
    expect(screen.queryByTestId("request-review")).toBeTruthy();
    expect(screen.queryByText("Deny all")).toBeNull();
  });
  it("AE96: a pending session request is listed and answered there; empty reads Nothing is waiting.", async () => {
    prompts.pending = [{ promptId: "p1", plane: "filesystem", subject: "/Users/me/Downloads/report.pdf", mode: "held", prompted: true, recordedAt: Date.now() - 60_000, expiresAt: Date.now() + 60_000, hits: 1, store: "pathGrants", copy: { mode: "held" } }] as never;
    await open();
    const row = await screen.findByTestId("access-request-p1");
    expect(row.textContent).toContain("Read ~/Downloads/report.pdf");
    expect(screen.getByTestId("requests").textContent).toContain("Waiting for you · 1");
    fireEvent.click(within(row).getByText("Allow"));
    await waitFor(() => expect(sentTo("POST", "/api/access/prompts/p1")).toHaveLength(1));
    expect(sentTo("POST", "/api/access/prompts/p1")[0].body).toMatchObject({ verdict: "allow-once", subject: "/Users/me/Downloads/report.pdf" });
  });
  it("AE96: nothing waiting", async () => {
    await open();
    expect((await screen.findByTestId("requests-empty")).textContent).toBe("Nothing is waiting.");
    expect(screen.getByTestId("requests").textContent).toContain("Waiting for you · 0");
  });
});

describe("AE97 Recent questions", () => {
  it("AE97: Forget removes the row with no grant write; a refusal sends only the forget request; empty text", async () => {
    prompts.verdicts = [{ answeredBy: "operator", promptId: "a", plane: "filesystem", subject: "/Users/me/Projects/pi-kb-indexer/README.md", outcome: "allow-once", at: Date.now() - 9 * 60_000 }] as never;
    prompts.refusals = [{ plane: "filesystem", subject: "/Users/me/dotfiles/.zshrc", refusedAt: Date.now() - 2 * 3600_000 }] as never;
    await open();
    const rows = await screen.findAllByTestId("ask-row");
    expect(rows[0].textContent).toContain("Read ~/Projects/pi-kb-indexer/README.md");
    expect(rows[0].textContent).toContain("Allowed · Just this once · 9 min ago");
    await menu(rows[0]);
    fireEvent.click(screen.getByRole("menuitem", { name: "Forget this answer" }));
    await waitFor(() => expect(screen.getAllByTestId("ask-row")).toHaveLength(1));
    expect(calls.filter((c) => c.method !== "GET")).toHaveLength(0);
    await menu(screen.getByTestId("ask-row"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Forget this answer" }));
    await waitFor(() => expect(screen.queryByTestId("ask-row")).toBeNull());
    const writes = calls.filter((c) => c.method !== "GET");
    expect(writes).toHaveLength(1);
    expect(writes[0].method).toBe("DELETE");
    expect(writes[0].url).toContain("/api/access/refusals");
    expect(screen.getByTestId("asks-empty").textContent).toBe("pi has not asked anything yet.");
  });
});

describe("AE98 Advanced and the environment override", () => {
  it("AE98: turning the path check off shows the note, counts 1 and writes nothing until Save", async () => {
    config = { ...base, agentPathGate: { enabled: true, timeoutSeconds: 120 } };
    await open();
    fireEvent.click(within(screen.getAllByTestId("settings-advanced").at(-1) as HTMLElement).getByRole("button", { name: /^Advanced/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Check files outside the session folder" }));
    expect(screen.getByTestId("path-gate-note").textContent).toBe("pi can read and change files anywhere you can.");
    expect((await screen.findByTestId("settings-save-bar")).textContent).toContain("1 unsaved change");
    expect(sentTo("PUT", "/api/config")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("save-btn"));
    await waitFor(() => expect(sentTo("PUT", "/api/config")).toHaveLength(1));
    expect(sentTo("PUT", "/api/config")[0].body.agentPathGate).toMatchObject({ enabled: false });
  });
  it("AE98: an environment override reads off, is read-only and says so", async () => {
    config = { ...base, agentPathGate: { enabled: true, timeoutSeconds: 120 }, agentPathGateEnvOverride: "off" };
    await open();
    fireEvent.click(within(screen.getAllByTestId("settings-advanced").at(-1) as HTMLElement).getByRole("button", { name: /^Advanced/ }));
    const sw = screen.getByRole("switch", { name: "Check files outside the session folder" }) as HTMLButtonElement;
    expect(sw.getAttribute("aria-checked")).toBe("false");
    expect(sw.disabled).toBe(true);
    expect(screen.getByTestId("path-gate").textContent).toContain("Set by environment");
    expect(screen.getByTestId("path-gate-note").textContent).toBe("pi can read and change files anywhere you can.");
  });
  it("AE98: Ask before using files goes through Save", async () => {
    await open();
    fireEvent.click(within(screen.getAllByTestId("settings-advanced").at(-1) as HTMLElement).getByRole("button", { name: /^Advanced/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Ask before using files" }));
    expect((await screen.findByTestId("settings-save-bar")).textContent).toContain("1 unsaved change");
    expect(sentTo("PUT", "/api/config")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("save-btn"));
    await waitFor(() => expect(sentTo("PUT", "/api/config")).toHaveLength(1));
    expect(sentTo("PUT", "/api/config")[0].body).toEqual({ accessGrants: { promptEnabled: false } });
  });
});

describe("AE99 Other grants", () => {
  it("AE99: lists CORS, KB and preview-egress with plain store names; Remove confirms; Cancel keeps", async () => {
    await open();
    const others = screen.getByTestId("others");
    expect(others.textContent).toContain("Other grants · 3");
    expect(others.textContent).toContain("https://cdn.tailwindcss.com");
    expect(others.textContent).toContain("project /p");
    expect(others.textContent).not.toContain("previewEgress");
    await menu(within(others).getByTestId("other-corsOrigins"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("Remove https://dash.dana-home.example?");
    fireEvent.click(screen.getByText("Cancel"));
    expect(sentTo("DELETE", "/api/access/cors-origin")).toHaveLength(0);
    await menu(within(others).getByTestId("other-previewEgress"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Remove" }));
    fireEvent.click(screen.getByTestId("settings-confirm-dialog-confirm"));
    await waitFor(() => expect(sentTo("DELETE", "/api/access/preview-egress")).toHaveLength(1));
    expect(sentTo("DELETE", "/api/access/preview-egress")[0].body).toEqual({ project: "/p", origin: "https://cdn.tailwindcss.com" });
  });
  it("AE99: empty says nothing else is allowed", async () => {
    snap.corsOrigins = []; snap.kbTrust = []; snap.previewEgress = [];
    await open();
    expect((await screen.findByTestId("others-empty")).textContent).toBe("Nothing else is allowed.");
  });
});

describe("AE122 Trusted in pi", () => {
  it("AE122: the switch shows the real sources.pinned value and writes it on Save; Stop trusting asks first", async () => {
    await open();
    const sw = await screen.findByRole("switch", { name: "Trust folders added without a dialog" });
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    expect((await screen.findByTestId("settings-save-bar")).textContent).toContain("1 unsaved change");
    expect(sentTo("PUT", "/api/config")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("save-btn"));
    await waitFor(() => expect(sentTo("PUT", "/api/config")).toHaveLength(1));
    expect(sentTo("PUT", "/api/config")[0].body).toEqual({ piTrustMirror: { sources: { pinned: false } } });
  });
  it("AE122: pinned false stored reads off; Stop trusting confirm names the folder and Cancel changes nothing; ignored row shows its code", async () => {
    trust.config.sources.pinned = false;
    await open();
    expect((await screen.findByRole("switch", { name: "Trust folders added without a dialog" })).getAttribute("aria-checked")).toBe("false");
    const row = await screen.findByTestId("trusted-pi-agent-dashboard");
    await menu(row);
    fireEvent.click(screen.getByRole("menuitem", { name: "Stop trusting" }));
    expect(screen.getByRole("alertdialog").textContent).toContain("Stop trusting pi-agent-dashboard in pi?");
    expect(screen.getByRole("alertdialog").textContent).toContain("pi will ask before it starts extensions or servers found in this folder.");
    fireEvent.click(screen.getByText("Cancel"));
    expect(sentTo("PUT", "/api/access/pi-trust/choice")).toHaveLength(0);
    expect(screen.getByTestId("ignored-tmp").textContent).toContain("forbidden-folder");
    expect(screen.getByTestId("trust-codes").textContent).toContain("not-covered");
  });
});

describe("AE154 A second surface adds rather than restarts", () => {
  it("AE154: a running session is shown, not restarted, by a second surface", async () => {
    const t0 = Date.now();
    yoloStatus.publish({ available: true, durationsMinutes: [15, 30, 60], session: { source: "operator", activatedAt: t0, expiresAt: t0 + 900_000, unscoped: false, roots: [{ path: DASH, addedAt: t0 }, { path: "/Users/me/other", addedAt: t0 }] } });
    const { StopAskingSection } = await import("../pages/StopAskingSection.js");
    render(<StopAskingSection base={DASH} durations={[15, 30, 60]} available />);
    expect(screen.getByTestId("yolo-running").textContent).toContain("Not asking in pi-agent-dashboard, other");
    expect(screen.queryByTestId("yolo-go")).toBeNull();
    expect(sentTo("POST", "/api/access/yolo")).toHaveLength(0);
  });
});
