/**
 * The two surfaces, strictly separated by scope (tasks 5.4, 5.5, 6.5; test-plan F1–F4 at component level):
 *   - GLOBAL `CodegraphSettingsPanel`: ladder + resolved path/version + Install + Re-probe, NO per-worktree state.
 *   - FOLDER `CodegraphFolderPanel` / `CodegraphFolderSection`: freshness + folder actions + ONE-LINE binary outcome +
 *     `Manage in Settings →`; NO ladder, NO install action; a blocker replaces the index section when no binary resolves.
 * See change: add-codegraph-code-plane.
 */
import {
  CurrentPluginLayer,
  createFolderMenuStore,
  FolderMenuProvider,
  type FolderMenuStore,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { CodegraphBinaryState, CodegraphIndexSummary, CodegraphRung, CodegraphStatus } from "../../shared/codegraph-plugin-types.js";
import { CodegraphFolderClaim } from "../CodegraphFolderClaim.js";
import { CodegraphFolderPanel } from "../CodegraphFolderPanel.js";
import { CodegraphFolderSection } from "../CodegraphFolderSection.js";
import { CodegraphSettingsClaim } from "../CodegraphSettingsClaim.js";
import { CodegraphSettingsPanel } from "../CodegraphSettingsPanel.js";
import { codegraphFolderUrl } from "../codegraph-api.js";
import { resetCodegraphStores } from "../useCodegraphStats.js";

const cwd = "/repo/alpha";

beforeEach(() => {
  resetCodegraphStores();
});
afterEach(() => {
  cleanup();
  resetCodegraphStores();
  vi.restoreAllMocks();
});

const resp = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, statusText: "", headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;

function bin(rung: CodegraphRung = "path", path = "/usr/local/bin/codegraph"): CodegraphBinaryState {
  return { available: true, path, rung, version: "codegraph 1.6.7", rejected: [] };
}
const NONE: CodegraphBinaryState = { available: false, reason: "no binary", installHint: "npm install -g @colbymchenry/codegraph", rejected: [{ path: "/tmp/fake/codegraph", rung: "path", reason: "version probe failed" }] };
function index(over: Partial<CodegraphIndexSummary> = {}): CodegraphIndexSummary {
  return {
    initialized: true,
    ready: true,
    rebuildInProgress: false,
    fileCount: 318,
    nodeCount: 12482,
    lastIndexed: "2026-01-01T00:00:00Z",
    pending: { added: 0, modified: 0, removed: 0 },
    pendingTotal: 0,
    languages: ["TypeScript", "TSX"],
    ...over,
  };
}
function status(over: Partial<CodegraphStatus> = {}): CodegraphStatus {
  return { folderMissing: false, index: index(), indexing: false, jobStatus: "idle", ...over };
}

interface Host {
  binary: CodegraphBinaryState;
  status: CodegraphStatus;
  installResult?: { ok: true; binary: CodegraphBinaryState } | { ok: false; code: string; detail?: string };
}
/** The install endpoint of the fake server; flips the host binary on success (state the next probe returns). */
function installResponse(host: Host): Response {
  const r = host.installResult ?? { ok: true as const, binary: bin("npm-prefix") };
  if (!r.ok) return resp({ error: r.code, detail: r.detail }, 409);
  host.binary = r.binary;
  return resp({ binary: r.binary });
}

/** A routed fake server; mutable so a test can flip the host state (e.g. after an install). */
function server(host: Host) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    if (url === "/api/codegraph/binary/install" && method === "POST") return installResponse(host);
    if (url.startsWith("/api/codegraph/binary")) return resp(host.binary);
    if (url.startsWith("/api/codegraph/status")) return resp(host.binary.available ? host.status : { ...host.status, index: null, indexError: "unavailable" });
    if (method === "POST") return resp({ status: "running", jobId: "codegraph-1", kind: url.split("/").pop()?.split("?")[0] }, 202);
    return resp({}, 404);
  });
  (globalThis as { fetch?: unknown }).fetch = f;
  return f;
}
const posts = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST").map((c) => String(c[0]));

function renderIn(ui: React.ReactElement, hook?: ReturnType<typeof memoryLocation>["hook"], store: FolderMenuStore = createFolderMenuStore()) {
  const utils = render(
    <Router hook={hook}>
      <FolderMenuProvider store={store}>
        <CurrentPluginLayer pluginId="codegraph">{ui}</CurrentPluginLayer>
      </FolderMenuProvider>
    </Router>,
  );
  return { ...utils, store };
}

// ── GLOBAL surface ────────────────────────────────────────────────
describe("global CodegraphSettingsPanel (F1)", () => {
  it("resolved binary: 4-rung ladder with the active rung marked, path, version, Install + Re-probe — and NO per-worktree state", async () => {
    server({ binary: bin("path"), status: status() });
    const { findByTestId, getByTestId, queryByTestId, container } = renderIn(<CodegraphSettingsPanel />);
    const ladder = await findByTestId("codegraph-ladder");
    const rungs = ladder.querySelectorAll("li");
    expect(rungs).toHaveLength(4); // Electron bundling was struck: no "bundled" rung
    expect(ladder.textContent).not.toMatch(/bundled/i);
    const active = ladder.querySelectorAll('li[data-active="true"]');
    expect(active).toHaveLength(1);
    expect(active[0]).toBe(rungs[1]); // PATH is rung 2
    expect(active[0].getAttribute("aria-current")).toBe("step");
    expect(active[0].textContent).toMatch(/active/); // a word, not colour alone
    expect(getByTestId("codegraph-bin-path").textContent).toBe("/usr/local/bin/codegraph");
    expect(getByTestId("codegraph-version").textContent).toBe("codegraph 1.6.7");
    expect(getByTestId("codegraph-install")).toBeTruthy();
    expect(getByTestId("codegraph-reprobe")).toBeTruthy();
    // scope separation: no per-worktree index state on the global surface
    expect(queryByTestId("codegraph-index-detail")).toBeNull();
    expect(queryByTestId("codegraph-freshness")).toBeNull();
    expect(queryByTestId("codegraph-sync-now")).toBeNull();
    expect(queryByTestId("codegraph-reindex-now")).toBeNull();
    expect(container.textContent).not.toMatch(/pending files|force reindex|sync now/i);
  });

  it.each([
    ["override", 0],
    ["path", 1],
    ["npm-prefix", 2],
  ] as const)("the %s rung is the active one (index %i)", async (rung, idx) => {
    server({ binary: bin(rung), status: status() });
    const { findByTestId } = renderIn(<CodegraphSettingsPanel />);
    const ladder = await findByTestId("codegraph-ladder");
    expect(ladder.querySelector('li[data-active="true"]')).toBe(ladder.querySelectorAll("li")[idx]);
  });

  it("no binary: rung 4 is active, the install hint + skipped candidates show, and Install is the primary action", async () => {
    server({ binary: NONE, status: status() });
    const { findByTestId, getByTestId, queryByTestId } = renderIn(<CodegraphSettingsPanel />);
    const ladder = await findByTestId("codegraph-ladder");
    expect(ladder.querySelector('li[data-active="true"]')).toBe(ladder.querySelectorAll("li")[3]);
    expect(getByTestId("codegraph-no-binary").textContent).toContain("npm install -g @colbymchenry/codegraph");
    expect(getByTestId("codegraph-rejected").textContent).toContain("/tmp/fake/codegraph");
    expect(queryByTestId("codegraph-bin-path")).toBeNull();
    expect(getByTestId("codegraph-install").textContent).toBe("Install CodeGraph");
  });

  it("Install posts to the cwd-less endpoint, announces progress politely, then shows the installed state", async () => {
    const host: Host = { binary: NONE, status: status() };
    const f = server(host);
    const { findByTestId, getByTestId } = renderIn(<CodegraphSettingsPanel />);
    await findByTestId("codegraph-ladder");
    expect(getByTestId("codegraph-live").getAttribute("aria-live")).toBe("polite");
    fireEvent.click(getByTestId("codegraph-install"));
    await waitFor(() => expect(getByTestId("codegraph-bin-path").textContent).toBe("/usr/local/bin/codegraph"));
    expect(posts(f)).toEqual(["/api/codegraph/binary/install"]);
    expect(getByTestId("codegraph-live").textContent).toBe("CodeGraph installed");
    expect(getByTestId("codegraph-install").textContent).toBe("Reinstall / upgrade");
  });

  it("a typed install failure is announced as an alert and never claims installed", async () => {
    server({ binary: NONE, status: status(), installResult: { ok: false, code: "npm-absent", detail: "npm: not found" } });
    const { findByTestId, getByTestId, queryByTestId } = renderIn(<CodegraphSettingsPanel />);
    await findByTestId("codegraph-ladder");
    fireEvent.click(getByTestId("codegraph-install"));
    const alert = await findByTestId("codegraph-install-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("npm was not found");
    expect(alert.textContent).toContain("npm: not found");
    expect(queryByTestId("codegraph-bin-path")).toBeNull();
    expect(getByTestId("codegraph-live").textContent).toBe("");
  });

  it("Re-probe asks the server to refresh and re-renders the new answer", async () => {
    const host: Host = { binary: NONE, status: status() };
    const f = server(host);
    const { findByTestId, getByTestId } = renderIn(<CodegraphSettingsPanel />);
    await findByTestId("codegraph-ladder");
    host.binary = bin("override", "/opt/cg/codegraph");
    fireEvent.click(getByTestId("codegraph-reprobe"));
    await waitFor(() => expect(getByTestId("codegraph-bin-path").textContent).toBe("/opt/cg/codegraph"));
    expect(f.mock.calls.some((c) => c[0] === "/api/codegraph/binary?refresh=1")).toBe(true);
  });

  it("the settings claim renders the panel (task 5.5)", async () => {
    server({ binary: bin(), status: status() });
    const { findByTestId } = renderIn(<CodegraphSettingsClaim />);
    expect(await findByTestId("codegraph-ladder")).toBeTruthy();
  });
});

// ── FOLDER dialog ─────────────────────────────────────────────────
describe("folder CodegraphFolderPanel (F2, F3)", () => {
  it("ready index: freshness + Force reindex + ONE-LINE binary outcome + Manage in Settings → — and NO ladder / install action", async () => {
    server({ binary: bin(), status: status() });
    const { findByTestId, getByTestId, queryByTestId, queryByRole, container } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    await findByTestId("codegraph-index-detail");
    expect(getByTestId("codegraph-freshness").textContent).toBe("fresh");
    expect(getByTestId("codegraph-count").textContent).toContain("12,482 symbols");
    expect(getByTestId("codegraph-binary-status").textContent).toContain("/usr/local/bin/codegraph");
    const link = getByTestId("codegraph-manage-in-settings") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/settings/plugins/codegraph");
    expect(link.textContent).toBe("Manage in Settings →");
    expect((getByTestId("codegraph-reindex-now") as HTMLButtonElement).disabled).toBe(false);
    // scope separation: the host-global ladder + install live on the settings surface only
    expect(queryByTestId("codegraph-ladder")).toBeNull();
    expect(container.textContent).not.toMatch(/CODEGRAPH_BIN env|npm global prefix \(self-installed\)|system PATH/);
    expect(queryByTestId("codegraph-install")).toBeNull();
    expect(queryByRole("button", { name: /install codegraph/i })).toBeNull();
    expect(queryByTestId("codegraph-reprobe")).toBeNull();
  });

  it("the binary outcome is ONE line and the deep link navigates to the global page", async () => {
    server({ binary: bin(), status: status() });
    const loc = memoryLocation({ path: `/folder/x/codegraph`, record: true });
    const { findByTestId, getByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />, loc.hook);
    await findByTestId("codegraph-index-detail");
    expect(getByTestId("codegraph-binary-status").querySelectorAll("br").length).toBe(0);
    fireEvent.click(getByTestId("codegraph-manage-in-settings"));
    expect(loc.history?.at(-1)).toBe("/settings/plugins/codegraph");
  });

  it("stale: Sync now is the primary enabled action; not-indexed: Initialize starts the init job", async () => {
    const f = server({ binary: bin(), status: status({ index: index({ pendingTotal: 7, pending: { added: 0, modified: 7, removed: 0 } }) }) });
    const stale = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    await stale.findByTestId("codegraph-index-detail");
    expect(stale.getByTestId("codegraph-freshness").textContent).toBe("stale");
    const sync = stale.getByTestId("codegraph-sync-now") as HTMLButtonElement;
    expect(sync.disabled).toBe(false);
    fireEvent.click(sync);
    await waitFor(() => expect(posts(f)).toEqual([`/api/codegraph/sync?cwd=${encodeURIComponent(cwd)}`]));
    cleanup();
    resetCodegraphStores();

    const f2 = server({ binary: bin(), status: status({ index: null }) });
    const fresh = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    const init = (await fresh.findByTestId("codegraph-init")) as HTMLButtonElement;
    await waitFor(() => expect(init.disabled).toBe(false));
    expect(fresh.getByTestId("codegraph-freshness").textContent).toBe("not indexed");
    expect((fresh.getByTestId("codegraph-reindex-now") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(init);
    await waitFor(() => expect(posts(f2)).toEqual([`/api/codegraph/init?cwd=${encodeURIComponent(cwd)}`]));
  });

  it("an interrupted build (initialized, not ready) is not-indexed with Initialize offered, never fresh", async () => {
    server({ binary: bin(), status: status({ index: index({ ready: false }) }) });
    const { findByTestId, getByTestId, queryByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    await findByTestId("codegraph-init");
    expect(getByTestId("codegraph-freshness").textContent).toBe("not indexed");
    expect(queryByTestId("codegraph-index-detail")).toBeNull();
  });

  it("building: progressbar + disabled actions", async () => {
    server({ binary: bin(), status: status({ indexing: true, jobStatus: "running", jobKind: "init", index: index({ initialized: true, ready: false, rebuildInProgress: true, fileCount: 140, nodeCount: 5380 }) }) });
    const { findByTestId, getByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    const progress = await findByTestId("codegraph-job-progress");
    expect(progress.querySelector('[role="progressbar"]')).toBeTruthy();
    expect(progress.textContent).toContain("140 files");
    expect((getByTestId("codegraph-init") as HTMLButtonElement).disabled).toBe(true);
    expect((getByTestId("codegraph-reindex-now") as HTMLButtonElement).disabled).toBe(true);
    expect(getByTestId("codegraph-freshness").textContent).toBe("building");
  });

  it("a failed job is a role=alert with the machine code and the folder can retry", async () => {
    server({ binary: bin(), status: status({ jobStatus: "error", lastError: "lock-held", lastErrorDetail: "locked by another process" }) });
    const { findByTestId, getByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    const alert = await findByTestId("codegraph-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("lock-held");
    expect((getByTestId("codegraph-reindex-now") as HTMLButtonElement).disabled).toBe(false);
  });

  it("no binary resolves: the index section is REPLACED by the blocker; folder actions are disabled; no install action here (F3)", async () => {
    const f = server({ binary: NONE, status: status() });
    const { findByTestId, getByTestId, queryByTestId, queryByRole, getByRole } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    const blocker = await findByTestId("codegraph-binary-blocker");
    expect(blocker.textContent).toMatch(/not installed on this host/);
    expect(queryByTestId("codegraph-index-section")).toBeNull();
    expect(queryByTestId("codegraph-index-detail")).toBeNull();
    expect((getByTestId("codegraph-sync-now") as HTMLButtonElement).disabled).toBe(true);
    expect((getByTestId("codegraph-reindex-now") as HTMLButtonElement).disabled).toBe(true);
    // the only way forward is the global surface: a LINK, never an install button
    expect(queryByTestId("codegraph-install")).toBeNull();
    expect(queryByRole("button", { name: /install/i })).toBeNull();
    const link = getByRole("link", { name: /install codegraph in settings/i });
    expect(link.getAttribute("href")).toBe("/settings/plugins/codegraph");
    expect(getByTestId("codegraph-binary-status").textContent).toContain("not found");
    expect(getByTestId("codegraph-settled").textContent).toBe("binary not found");
    expect(queryByTestId("codegraph-ladder")).toBeNull();
    expect(posts(f)).toEqual([]);
  });

  it("the dialog renders its own exit (flush dialogs suppress the built-in ✕) and the settled word is aria-live", async () => {
    server({ binary: bin(), status: status() });
    const onBack = vi.fn();
    const { findByTestId, getByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={onBack} />);
    await findByTestId("codegraph-index-detail");
    const back = getByTestId("codegraph-folder-back") as HTMLButtonElement;
    expect(back.tagName).toBe("BUTTON");
    expect(back.getAttribute("aria-label")).toBe("Back");
    fireEvent.click(back);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(getByTestId("codegraph-settled").getAttribute("aria-live")).toBe("polite");
    expect(getByTestId("codegraph-settled").textContent).toBe("up to date");
  });

  it("the folder claim hands the decoded cwd to the panel and refuses an empty one", async () => {
    server({ binary: bin(), status: status() });
    const ok = renderIn(<CodegraphFolderClaim params={{}} cwd={cwd} onBack={() => {}} />);
    expect(await ok.findByTestId("codegraph-index-detail")).toBeTruthy();
    cleanup();
    const bad = renderIn(<CodegraphFolderClaim params={{}} onBack={() => {}} />);
    expect(bad.getByTestId("codegraph-bad-cwd").getAttribute("role")).toBe("alert");
  });
});

// ── Folder row (sidebar + worktree card) ──────────────────────────
describe("CodegraphFolderSection (task 5.5)", () => {
  const item = (store: FolderMenuStore) => store.getItems(cwd).find((i) => i.id === "codegraph-sync");

  it("fresh: symbols count + ONE enabled maintenance item that force-reindexes", async () => {
    const f = server({ binary: bin(), status: status() });
    const { findByTestId, getByTestId, store } = renderIn(<CodegraphFolderSection folder={{ cwd }} />);
    await waitFor(() => expect(getByTestId("folder-codegraph-section").dataset.state).toBe("fresh"));
    expect((await findByTestId("folder-codegraph-symbols")).textContent).toBe("12,482");
    expect(item(store)?.label).toBe("Force reindex");
    expect(item(store)?.disabled).toBe(false);
    act(() => item(store)?.onSelect());
    await waitFor(() => expect(posts(f)).toEqual([`/api/codegraph/index?cwd=${encodeURIComponent(cwd)}`]));
  });

  it("stale carries a worded marker and the Sync now verb", async () => {
    server({ binary: bin(), status: status({ index: index({ pendingTotal: 7 }) }) });
    const { getByTestId, store } = renderIn(<CodegraphFolderSection folder={{ cwd }} />);
    await waitFor(() => expect(getByTestId("folder-codegraph-section").dataset.state).toBe("stale"));
    expect(getByTestId("folder-codegraph-stale").textContent).toContain("7 stale");
    expect(item(store)?.label).toBe("Sync now");
  });

  it("host binary absent outranks the folder state: 'not installed', and the action only NAVIGATES to Settings (never installs)", async () => {
    const f = server({ binary: NONE, status: status() });
    const loc = memoryLocation({ path: "/", record: true });
    const { getByTestId, store } = renderIn(<CodegraphFolderSection folder={{ cwd }} />, loc.hook);
    await waitFor(() => expect(getByTestId("folder-codegraph-section").dataset.state).toBe("not-installed"));
    expect(getByTestId("folder-codegraph-count").textContent).toBe("not installed");
    expect(item(store)?.label).toBe("Install CodeGraph in Settings");
    act(() => item(store)?.onSelect());
    expect(loc.history?.at(-1)).toBe("/settings/plugins/codegraph");
    expect(posts(f)).toEqual([]); // no install, no job from a folder surface
  });

  it("indexing: worded state, action disabled", async () => {
    server({ binary: bin(), status: status({ indexing: true, jobStatus: "running" }) });
    const { getByTestId, store } = renderIn(<CodegraphFolderSection folder={{ cwd }} />);
    await waitFor(() => expect(getByTestId("folder-codegraph-section").dataset.state).toBe("indexing"));
    expect(getByTestId("folder-codegraph-count").textContent).toContain("indexing…");
    expect(item(store)?.disabled).toBe(true);
  });

  it("the pill opens the folder dialog route", async () => {
    server({ binary: bin(), status: status() });
    const loc = memoryLocation({ path: "/", record: true });
    const { getByTestId } = renderIn(<CodegraphFolderSection folder={{ cwd }} />, loc.hook);
    await waitFor(() => expect(getByTestId("folder-codegraph-section").dataset.state).toBe("fresh"));
    fireEvent.click(getByTestId("folder-codegraph-open"));
    expect(loc.history?.at(-1)).toBe(codegraphFolderUrl(cwd));
  });

  it("card placement: registers NO menu item and renders ONE sibling button outside the pill's role=button", async () => {
    const f = server({ binary: bin(), status: status() });
    const { getByTestId, store } = renderIn(<CodegraphFolderSection folder={{ cwd }} placement="card" />);
    await waitFor(() => expect(getByTestId("folder-codegraph-section").dataset.state).toBe("fresh"));
    expect(item(store)).toBeUndefined();
    const btn = getByTestId("folder-codegraph-card-action") as HTMLButtonElement;
    expect(btn.getAttribute("aria-label")).toBe("Force reindex");
    expect(btn.closest('[role="button"]')).toBeNull();
    fireEvent.click(btn);
    await waitFor(() => expect(posts(f)).toEqual([`/api/codegraph/index?cwd=${encodeURIComponent(cwd)}`]));
  });

  it("many rows share ONE host probe", async () => {
    const f = server({ binary: bin(), status: status() });
    renderIn(
      <>
        <CodegraphFolderSection folder={{ cwd: "/repo/a" }} />
        <CodegraphFolderSection folder={{ cwd: "/repo/b" }} />
        <CodegraphFolderSection folder={{ cwd: "/repo/c" }} placement="card" />
      </>,
    );
    await waitFor(() => expect(f.mock.calls.filter((c) => String(c[0]).startsWith("/api/codegraph/status")).length).toBe(3));
    expect(f.mock.calls.filter((c) => String(c[0]).startsWith("/api/codegraph/binary")).length).toBe(1);
  });
});

// ── Convergence (F4) ──────────────────────────────────────────────
describe("install convergence (F4)", () => {
  it("installing from the global section flips the folder dialog from blocker to index — no reload", async () => {
    const host: Host = { binary: NONE, status: status() };
    server(host);
    const { findByTestId, getByTestId, queryByTestId } = renderIn(
      <>
        <CodegraphSettingsPanel />
        <CodegraphFolderPanel cwd={cwd} onBack={() => {}} />
      </>,
    );
    await findByTestId("codegraph-binary-blocker");
    fireEvent.click(getByTestId("codegraph-install"));
    await waitFor(() => expect(getByTestId("codegraph-bin-path")).toBeTruthy());
    await waitFor(() => expect(queryByTestId("codegraph-binary-blocker")).toBeNull());
    expect(getByTestId("codegraph-index-detail")).toBeTruthy();
    expect(getByTestId("codegraph-binary-status").textContent).toContain("/usr/local/bin/codegraph");
    expect(queryByTestId("codegraph-ladder")?.closest('[data-testid="codegraph-folder-page"]')).toBeNull();
  });
});
