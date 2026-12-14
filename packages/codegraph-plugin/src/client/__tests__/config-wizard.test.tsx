/**
 * The config wizard, rendered (task 3.3): preset shown, approximate counts update on edit (debounced), save
 * (PUT then init), reconfigure (overwrite), long-lived owner (no job), errors, and absent when no binary resolves.
 * Plus the folder panel/row wiring: `?setup=1`, the "set up" hint outside the pill, busy/owned/failure rendering.
 * See change: codegraph-project-config-wizard (tasks 3.2, 3.3, 3.4).
 */
import { CurrentPluginLayer, createFolderMenuStore, FolderMenuProvider } from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { CodegraphBinaryState, CodegraphConfigLists, CodegraphConfigSaveResponse, CodegraphIndexSummary, CodegraphStatus } from "../../shared/codegraph-plugin-types.js";
import { CodegraphConfigWizard, SCAN_DEBOUNCE_MS } from "../CodegraphConfigWizard.js";
import { CodegraphFolderPanel } from "../CodegraphFolderPanel.js";
import { CodegraphFolderSection } from "../CodegraphFolderSection.js";
import { codegraphFolderUrl, codegraphSetupUrl } from "../codegraph-api.js";
import { resetCodegraphStores } from "../useCodegraphStats.js";

const cwd = "/repo/alpha";

beforeEach(() => resetCodegraphStores());
afterEach(() => {
  cleanup();
  resetCodegraphStores();
  vi.restoreAllMocks();
});

const resp = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, statusText: "", headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;

const BIN: CodegraphBinaryState = { available: true, path: "/usr/local/bin/codegraph", rung: "path", version: "codegraph 1.6.7", rejected: [] };
const NONE: CodegraphBinaryState = { available: false, reason: "no binary", installHint: "npm install -g x", rejected: [] };
const INDEX: CodegraphIndexSummary = { initialized: true, ready: true, rebuildInProgress: false, fileCount: 318, nodeCount: 12482, lastIndexed: "2026-01-01T00:00:00Z", pending: { added: 0, modified: 0, removed: 0 }, pendingTotal: 0, languages: ["TypeScript"] };
const status = (over: Partial<CodegraphStatus> = {}): CodegraphStatus => ({ folderMissing: false, index: INDEX, indexing: false, jobStatus: "idle", hasConfig: false, ...over });

const PRESET = { id: "monorepo" as const, label: "Monorepo", exclude: ["playwright-report/"], include: [], deprioritize: ["scripts/"] };

interface Fake {
  binary: CodegraphBinaryState;
  status: CodegraphStatus;
  config: { exists: boolean } & CodegraphConfigLists;
  save: () => { status: number; body: unknown };
  scanBodies: CodegraphConfigLists[];
  puts: Array<Record<string, unknown>>;
  /** Network order of the mutating calls. */
  order: string[];
  initStatus: number;
  scanFails: boolean;
  preset: typeof PRESET | { id: "empty"; label: string; exclude: string[]; include: string[]; deprioritize: string[] };
}
/** Fake server for the scan route: counts per top folder, 0 for an excluded one. */
function scanResponse(f: Fake, init?: RequestInit): Response {
  const body = JSON.parse(String(init?.body)) as CodegraphConfigLists;
  f.scanBodies.push(body);
  if (f.scanFails) return resp({ error: "invalid", message: "exclude: entry 1 must not be empty" }, 400);
  const off = new Set(body.exclude.map((e) => e.replace(/\/$/, "")));
  const rows = [
    { folder: "packages/", count: 900, kind: "top" as const },
    { folder: "openspec/", count: 120, kind: "top" as const },
  ].map((r) => ({ ...r, count: off.has(r.folder.replace(/\/$/, "")) ? 0 : r.count }));
  return resp({ rows, total: rows.reduce((n, r) => n + r.count, 0), truncated: false, source: "git" });
}

function route(f: Fake, url: string, init?: RequestInit): Response {
  const method = init?.method ?? "GET";
  const path = url.split("?")[0];
  switch (`${method} ${path}`) {
    case "GET /api/codegraph/binary":
      return resp(f.binary);
    case "GET /api/codegraph/status":
      return resp(f.status);
    case "GET /api/codegraph/config":
      return resp(f.config);
    case "GET /api/codegraph/config/preset":
      return resp(f.preset);
    case "POST /api/codegraph/config/scan":
      return scanResponse(f, init);
    case "PUT /api/codegraph/config": {
      f.order.push("PUT config");
      f.puts.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      const r = f.save();
      return resp(r.body, r.status);
    }
    default:
      if (method !== "POST") return resp({}, 404);
      f.order.push(`POST ${path.split("/").pop()}`);
      return f.initStatus === 202 ? resp({ status: "running", jobId: "codegraph-1", kind: "init" }, 202) : resp({ error: "binary-unavailable" }, f.initStatus);
  }
}

function fake(over: Partial<Fake> = {}): Fake {
  const f: Fake = {
    binary: BIN,
    status: status(),
    config: { exists: false, exclude: [], include: [], deprioritize: [] },
    save: () => ({ status: 200, body: { saved: true, created: true, rebuildMustWait: false } satisfies CodegraphConfigSaveResponse }),
    scanBodies: [],
    puts: [],
    order: [],
    initStatus: 202,
    scanFails: false,
    preset: PRESET,
    ...over,
  };
  (globalThis as { fetch?: unknown }).fetch = vi.fn(async (url: string, init?: RequestInit) => route(f, url, init));
  return f;
}

function renderIn(ui: React.ReactElement, hook?: ReturnType<typeof memoryLocation>["hook"], searchHook?: ReturnType<typeof memoryLocation>["searchHook"]) {
  const menu = createFolderMenuStore();
  const wrap = (inner: React.ReactElement) => (
    <Router hook={hook} searchHook={searchHook}>
      <FolderMenuProvider store={menu}>
        <CurrentPluginLayer pluginId="codegraph">{inner}</CurrentPluginLayer>
      </FolderMenuProvider>
    </Router>
  );
  const r = render(wrap(ui));
  return { ...r, rerenderIn: (next: React.ReactElement) => r.rerender(wrap(next)) };
}
const wizard = (onSaved = vi.fn(), onClose = vi.fn()) => ({ onSaved, onClose, ui: <CodegraphConfigWizard cwd={cwd} onSaved={onSaved} onClose={onClose} /> });

describe("CodegraphConfigWizard", () => {
  it("shows the detected preset, its lists and approximate counts", async () => {
    const f = fake();
    const { ui } = wizard();
    const { findByRole, getByTestId, getByRole } = renderIn(ui);
    const radio = (await findByRole("radio", { name: "Monorepo" })) as HTMLInputElement;
    expect(radio.checked).toBe(true);
    expect(getByRole("radiogroup", { name: /starting point/i })).toBeTruthy();
    expect((getByTestId("codegraph-wizard-exclude") as HTMLTextAreaElement).value).toBe("playwright-report/");
    expect((getByTestId("codegraph-wizard-deprioritize") as HTMLTextAreaElement).value).toBe("scripts/");
    expect(getByTestId("codegraph-wizard-title").textContent).toBe("Set up Code graph");
    await waitFor(() => expect(getByTestId("codegraph-wizard-counts")).toBeTruthy());
    // always labelled approximate: the column header AND the live total
    expect(getByTestId("codegraph-wizard-counts").textContent).toContain("Files (approx.)");
    const total = getByTestId("codegraph-wizard-total");
    expect(total.textContent).toBe("≈ 1,020 files (approximate; exact count after indexing)");
    expect(total.getAttribute("aria-live")).toBe("polite");
    expect(f.scanBodies[0]).toEqual({ exclude: ["playwright-report/"], include: [], deprioritize: ["scripts/"] });
  });

  it("labelled, keyboard-reachable fields; the heading takes focus on open", async () => {
    fake();
    const { ui } = wizard();
    const { findByRole, getByLabelText, getByTestId } = renderIn(ui);
    await findByRole("radio", { name: "Monorepo" });
    expect(getByLabelText("Exclude")).toBe(getByTestId("codegraph-wizard-exclude"));
    expect(getByLabelText("Include (override gitignore)")).toBe(getByTestId("codegraph-wizard-include"));
    expect(getByLabelText("Deprioritize")).toBe(getByTestId("codegraph-wizard-deprioritize"));
    expect(document.activeElement).toBe(getByTestId("codegraph-wizard-title"));
  });

  it("editing the lists re-scans after the debounce and the approximate counts update", async () => {
    const f = fake();
    const { ui } = wizard();
    const { findByTestId, getByTestId } = renderIn(ui);
    await findByTestId("codegraph-wizard-counts");
    const before = f.scanBodies.length;
    const ex = getByTestId("codegraph-wizard-exclude");
    fireEvent.change(ex, { target: { value: "playwright-report/\nopenspec/" } });
    fireEvent.change(ex, { target: { value: "playwright-report/\nopenspec/\n" } }); // a burst is ONE scan
    await waitFor(() => expect(getByTestId("codegraph-wizard-total").textContent).toContain("≈ 900 files"), { timeout: 3000 });
    expect(f.scanBodies.length).toBe(before + 1);
    expect(f.scanBodies.at(-1)?.exclude).toEqual(["playwright-report/", "openspec/"]);
    const rows = getByTestId("codegraph-wizard-counts").querySelectorAll("tbody tr");
    expect(rows[1].textContent).toContain("openspec/");
    expect(rows[1].textContent).toContain("excluded"); // a worded status, not colour
    expect(SCAN_DEBOUNCE_MS).toBeGreaterThan(0);
  });

  it("a rejected scan is announced as an alert and keeps the last counts", async () => {
    const f = fake();
    const { ui } = wizard();
    const { findByTestId, getByTestId } = renderIn(ui);
    await findByTestId("codegraph-wizard-counts");
    f.scanFails = true;
    fireEvent.change(getByTestId("codegraph-wizard-include"), { target: { value: "x/" } });
    const alert = await findByTestId("codegraph-wizard-scan-error", undefined, { timeout: 3000 });
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("exclude: entry 1 must not be empty");
    expect(getByTestId("codegraph-wizard-counts")).toBeTruthy();
  });

  it("Save writes the lists (PUT, no overwrite) THEN starts the init job, then reports saved", async () => {
    const f = fake();
    const { ui, onSaved } = wizard();
    const { findByRole, getByTestId } = renderIn(ui);
    await findByRole("radio", { name: "Monorepo" });
    fireEvent.change(getByTestId("codegraph-wizard-exclude"), { target: { value: "playwright-report/\nopenspec/changes/" } });
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
    expect(f.order).toEqual(["PUT config", "POST init"]);
    expect(f.puts[0]).toEqual({ exclude: ["playwright-report/", "openspec/changes/"], include: [], deprioritize: ["scripts/"], overwrite: false });
  });

  it("reconfigure: starts from the current file, saves with overwrite, titled Reconfigure", async () => {
    const f = fake({ config: { exists: true, exclude: ["spike/"], include: ["Tools/"], deprioritize: [] } });
    const { ui, onSaved } = wizard();
    const { findByRole, getByTestId } = renderIn(ui);
    const current = (await findByRole("radio", { name: "Current codegraph.json" })) as HTMLInputElement;
    expect(current.checked).toBe(true);
    expect(getByTestId("codegraph-wizard-title").textContent).toBe("Reconfigure Code graph");
    expect((getByTestId("codegraph-wizard-exclude") as HTMLTextAreaElement).value).toBe("spike/");
    // picking the detected preset swaps the lists; editing afterwards leaves no radio checked ("custom")
    fireEvent.click(await findByRole("radio", { name: "Monorepo" }));
    expect((getByTestId("codegraph-wizard-exclude") as HTMLTextAreaElement).value).toBe("playwright-report/");
    fireEvent.change(getByTestId("codegraph-wizard-exclude"), { target: { value: "x/" } });
    expect((await findByRole("radio", { name: "Monorepo" })) as HTMLInputElement).toHaveProperty("checked", false);
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(f.puts[0]).toMatchObject({ exclude: ["x/"], overwrite: true });
    expect(f.order).toEqual(["PUT config", "POST init"]);
  });

  it("a long-lived owner (rebuildMustWait): the file is saved, NO job is started, and the caller is told", async () => {
    const result = { saved: true, created: false, rebuildMustWait: true, lockHolder: { pid: 77, kind: "long-lived" } };
    const f = fake({ save: () => ({ status: 200, body: result }) });
    const { ui, onSaved } = wizard();
    const { findByRole, getByTestId } = renderIn(ui);
    await findByRole("radio", { name: "Monorepo" });
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith(result));
    expect(f.order).toEqual(["PUT config"]);
  });

  it("409 exists is an alert, no job starts, and Save stays available", async () => {
    const f = fake({ save: () => ({ status: 409, body: { error: "exists", message: "exists" } }) });
    const { ui, onSaved } = wizard();
    const { findByRole, findByTestId, getByTestId } = renderIn(ui);
    await findByRole("radio", { name: "Monorepo" });
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    const alert = await findByTestId("codegraph-wizard-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toMatch(/already exists/);
    expect(f.order).toEqual(["PUT config"]);
    expect(onSaved).not.toHaveBeenCalled();
    expect((getByTestId("codegraph-wizard-save") as HTMLButtonElement).disabled).toBe(false);
  });

  it("saved but the index could not start: says so, and a retry overwrites the file it just wrote", async () => {
    const f = fake({ initStatus: 409 });
    const { ui, onSaved } = wizard();
    const { findByRole, findByTestId, getByTestId } = renderIn(ui);
    await findByRole("radio", { name: "Monorepo" });
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    expect((await findByTestId("codegraph-wizard-error")).textContent).toMatch(/saved, but the index could not start/);
    expect(onSaved).not.toHaveBeenCalled();
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    await waitFor(() => expect(f.puts.length).toBe(2));
    expect(f.puts[1]).toMatchObject({ overwrite: true });
  });

  it("a detected preset of id `empty` renders ONE Empty radio, checked", async () => {
    fake({ preset: { id: "empty", label: "Empty", exclude: [], include: [], deprioritize: [] } });
    const { ui } = wizard();
    const { findAllByRole } = renderIn(ui);
    const radios = (await findAllByRole("radio", { name: "Empty" })) as HTMLInputElement[];
    expect(radios).toHaveLength(1);
    expect(radios[0].checked).toBe(true);
  });

  it("changing cwd while mounted resets the wizard: no forced overwrite or stale error from the previous folder", async () => {
    const f = fake({ initStatus: 409 });
    const onSaved = vi.fn();
    const onClose = vi.fn();
    const a = <CodegraphConfigWizard cwd="/repo/a" onSaved={onSaved} onClose={onClose} />;
    const b = <CodegraphConfigWizard cwd="/repo/b" onSaved={onSaved} onClose={onClose} />;
    const { findByRole, findByTestId, getByTestId, queryByTestId, rerenderIn } = renderIn(a);
    await findByRole("radio", { name: "Monorepo" });
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    await findByTestId("codegraph-wizard-error"); // saved in A (file written), index start failed
    rerenderIn(b);
    await waitFor(() => expect((globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls.some((c) => String(c[0]).includes("config?cwd=%2Frepo%2Fb"))).toBe(true));
    await findByRole("radio", { name: "Monorepo" });
    expect(queryByTestId("codegraph-wizard-error")).toBeNull();
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    await waitFor(() => expect(f.puts.length).toBe(2));
    expect(f.puts[1]).toMatchObject({ overwrite: false });
  });

  it("Cancel and Escape close without writing anything", async () => {
    const f = fake();
    const { ui, onClose } = wizard();
    const { findByRole, getByTestId } = renderIn(ui);
    await findByRole("radio", { name: "Monorepo" });
    fireEvent.click(getByTestId("codegraph-wizard-cancel"));
    fireEvent.keyDown(getByTestId("codegraph-wizard"), { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(f.order).toEqual([]);
  });
});

describe("CodegraphFolderPanel — wizard entry", () => {
  it("?setup=1 opens the wizard; Cancel closes it, drops the param and returns focus to the trigger", async () => {
    fake();
    const loc = memoryLocation({ path: `${codegraphFolderUrl(cwd)}?setup=1`, record: true });
    const { findByTestId, queryByTestId, getByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />, loc.hook, loc.searchHook);
    expect(await findByTestId("codegraph-wizard")).toBeTruthy();
    fireEvent.click(getByTestId("codegraph-wizard-cancel"));
    await waitFor(() => expect(queryByTestId("codegraph-wizard")).toBeNull());
    expect(loc.history?.at(-1)).toBe(codegraphFolderUrl(cwd));
    const trigger = getByTestId("codegraph-setup-open");
    expect(trigger.textContent).toBe("Set up");
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it("the footer button opens the wizard (Reconfigure when a codegraph.json exists)", async () => {
    fake({ status: status({ hasConfig: true }), config: { exists: true, exclude: ["a/"], include: [], deprioritize: [] } });
    const { findByTestId, getByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    const open = await findByTestId("codegraph-setup-open");
    expect(open.textContent).toBe("Reconfigure");
    fireEvent.click(open);
    expect((await findByTestId("codegraph-wizard-title")).textContent).toBe("Reconfigure Code graph");
    expect(getByTestId("codegraph-wizard")).toBeTruthy();
  });

  it("saving closes the wizard and the panel refetches; with a long-lived owner it says the rebuild must wait", async () => {
    const f = fake({ save: () => ({ status: 200, body: { saved: true, created: true, rebuildMustWait: true, lockHolder: { pid: 77, kind: "long-lived" } } }) });
    const { findByTestId, getByTestId, queryByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    fireEvent.click(await findByTestId("codegraph-setup-open"));
    await findByTestId("codegraph-wizard-counts");
    fireEvent.click(getByTestId("codegraph-wizard-save"));
    const notice = await findByTestId("codegraph-config-saved");
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.textContent).toContain("pid 77");
    expect(queryByTestId("codegraph-wizard")).toBeNull();
    expect(f.order).toEqual(["PUT config"]);
  });

  it("no binary: the blocker is the only content — no wizard, no set-up button, even with ?setup=1", async () => {
    const f = fake({ binary: NONE });
    const loc = memoryLocation({ path: `${codegraphFolderUrl(cwd)}?setup=1` });
    const { findByTestId, queryByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />, loc.hook, loc.searchHook);
    await findByTestId("codegraph-binary-blocker");
    expect(queryByTestId("codegraph-wizard")).toBeNull();
    expect(queryByTestId("codegraph-setup-open")).toBeNull();
    expect(f.scanBodies).toEqual([]);
    expect(f.order).toEqual([]);
  });
});

describe("CodegraphFolderPanel — busy, owned and recorded failures", () => {
  it("busy: worded notice with the pid, Retry enabled, folder actions disabled", async () => {
    const f = fake({ status: status({ lockHolder: { pid: 4242, kind: "short-lived" } }) });
    const { findByTestId, getByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    const notice = await findByTestId("codegraph-lock-notice");
    expect(notice.getAttribute("role")).toBe("status");
    expect(notice.textContent).toContain("pid 4242");
    expect(getByTestId("codegraph-freshness").textContent).toBe("busy");
    expect((getByTestId("codegraph-reindex-now") as HTMLButtonElement).disabled).toBe(true);
    const retry = getByTestId("codegraph-retry") as HTMLButtonElement;
    expect(retry.disabled).toBe(false);
    fireEvent.click(retry);
    await waitFor(() => expect(f.order).toEqual(["POST index"]));
  });

  it("owned by a long-lived process: says another process owns the index, Retry stays enabled", async () => {
    fake({ status: status({ lockHolder: { pid: 99, kind: "long-lived" } }) });
    const { findByTestId, getByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    expect((await findByTestId("codegraph-lock-notice")).textContent).toMatch(/pid 99\) owns this index/);
    expect(getByTestId("codegraph-freshness").textContent).toBe("owned elsewhere");
    expect((getByTestId("codegraph-retry") as HTMLButtonElement).disabled).toBe(false);
    expect(getByTestId("codegraph-settled").textContent).toBe("owned by another process");
  });

  it("a recorded failure shows its operation, code, exit code and stderr tail", async () => {
    fake({ status: status({ lastFailure: { at: "2026-01-02T00:00:00Z", op: "init", code: "exit-nonzero", exitCode: 1, stderr: "SQLITE_CORRUPT: database disk image is malformed" } }) });
    const { findByTestId } = renderIn(<CodegraphFolderPanel cwd={cwd} onBack={() => {}} />);
    const alert = await findByTestId("codegraph-error");
    expect(alert.getAttribute("role")).toBe("alert");
    expect(alert.textContent).toContain("exit-nonzero");
    const detail = alert.querySelector('[data-testid="codegraph-last-failure"]');
    expect(detail?.textContent).toContain("init · exit-nonzero · exit 1");
    expect(detail?.textContent).toContain("SQLITE_CORRUPT");
  });
});

describe("CodegraphFolderSection — the set-up hint and the new states", () => {
  const renderRow = (hook?: ReturnType<typeof memoryLocation>["hook"], placement: "sidebar" | "card" = "sidebar") => renderIn(<CodegraphFolderSection folder={{ cwd }} placement={placement} />, hook);

  it("unconfigured + indexed: the pill shows the index state and the hint is a separate control OUTSIDE the pill", async () => {
    fake();
    const { getByTestId } = renderRow();
    await waitFor(() => expect(getByTestId("folder-codegraph-section").dataset.state).toBe("fresh"));
    const hint = getByTestId("folder-codegraph-setup-hint");
    const pill = getByTestId("folder-codegraph-open");
    expect(pill.contains(hint)).toBe(false);
    expect(hint.closest('[role="button"]')).toBeNull();
    expect(pill.textContent).toContain("12,482");
    expect(hint.getAttribute("aria-label")).toBe("Set up Code graph");
  });

  it("activating the hint opens the folder page with the wizard flag", async () => {
    fake();
    const loc = memoryLocation({ path: "/", record: true });
    const { getByTestId } = renderRow(loc.hook);
    await waitFor(() => expect(getByTestId("folder-codegraph-setup-hint")).toBeTruthy());
    fireEvent.click(getByTestId("folder-codegraph-setup-hint"));
    expect(loc.history?.at(-1)).toBe(codegraphSetupUrl(cwd));
    expect(codegraphSetupUrl(cwd)).toBe(`${codegraphFolderUrl(cwd)}?setup=1`);
  });

  it("no hint once configured, while unknown, or without a binary", async () => {
    fake({ status: status({ hasConfig: true }) });
    const a = renderRow();
    await waitFor(() => expect(a.getByTestId("folder-codegraph-section").dataset.state).toBe("fresh"));
    expect(a.queryByTestId("folder-codegraph-setup-hint")).toBeNull();
    cleanup();
    resetCodegraphStores();
    fake({ binary: NONE });
    const b = renderRow();
    await waitFor(() => expect(b.getByTestId("folder-codegraph-section").dataset.state).toBe("not-installed"));
    expect(b.queryByTestId("folder-codegraph-setup-hint")).toBeNull();
  });

  it("card placement keeps its action button and gains the hint as a sibling", async () => {
    fake();
    const { getByTestId } = renderRow(undefined, "card");
    await waitFor(() => expect(getByTestId("folder-codegraph-setup-hint")).toBeTruthy());
    expect(getByTestId("folder-codegraph-card-action")).toBeTruthy();
  });

  it("busy carries a word and the pid; owned says another process; Retry is the one action", async () => {
    fake({ status: status({ lockHolder: { pid: 31, kind: "short-lived" } }) });
    const busy = renderRow();
    await waitFor(() => expect(busy.getByTestId("folder-codegraph-section").dataset.state).toBe("busy"));
    expect(busy.getByTestId("folder-codegraph-count").textContent).toBe("busypid 31");
    cleanup();
    resetCodegraphStores();
    fake({ status: status({ lockHolder: { pid: 32, kind: "long-lived" } }) });
    const owned = renderRow();
    await waitFor(() => expect(owned.getByTestId("folder-codegraph-section").dataset.state).toBe("owned"));
    expect(owned.getByTestId("folder-codegraph-count").textContent).toContain("other process");
  });
});
