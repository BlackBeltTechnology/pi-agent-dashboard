/**
 * FolderKbSection — five-state render + reindex/navigation (tasks 3.1–3.3).
 *
 * The pill is STATE-ONLY: the three former controls (`retry` / `index now` /
 * `reindex`) are ONE declarative folder-actions-menu item whose label, badge and
 * disabled state vary by KB state, so the state assertions below read the
 * contribution registry rather than pill buttons.
 * See change: add-kb-folder-slot; move-slot-actions-to-menu
 * (test-plan #E10, #E11, #E19, #F4).
 */

import {
  CurrentPluginLayer,
  createFolderMenuStore,
  FolderMenuProvider,
  type FolderMenuStore,
  PluginContextProvider,
} from "@blackbelt-technology/dashboard-plugin-runtime/host";
import { mdiAlertOutline, mdiPinOutline } from "@mdi/js";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Router } from "wouter";
import { memoryLocation } from "wouter/memory-location";
import type { KbStats } from "../../shared/kb-plugin-types.js";
import { FolderKbSection } from "../FolderKbSection.js";
import { kbSettingsUrl } from "../kb-api.js";
import { getKbStatsStore, type KbStatsSnapshot } from "../kb-stats-store.js";
import { deriveKbRowState } from "../useKbAction.js";
import { PIN_GUARD_MS, resetKbStatsStores } from "../useKbStats.js";
import { createHarness } from "./page-harness.js";

const cwd = "/repo/alpha";

function stats(over: Partial<KbStats> = {}): KbStats {
  return { files: 10, chunks: 100, indexed: true, staleCount: 0, indexing: false, jobStatus: "idle", ...over };
}

function jsonResp(body: unknown, ok = true, status = 200): Response {
  return { ok, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body } as unknown as Response;
}
function mockStats(s: KbStats) {
  return vi.fn(async (_url: string, init?: RequestInit) => {
    // Reindex is non-blocking: POST returns 202 { status:"running" }.
    if (init?.method === "POST") return jsonResp({ status: "running", jobId: "kb-1" });
    return jsonResp(s);
  });
}

// The per-cwd stats store is a module singleton — reset it so no snapshot,
// poll or armed guard leaks between tests. See change: fix-kb-card-refresh-and-shared-stats.
beforeEach(() => { resetKbStatsStores(); });
afterEach(() => { cleanup(); resetKbStatsStores(); vi.restoreAllMocks(); });

// Stub shell context: `usePluginSend` throws outside a PluginContextProvider, so
// every render site wraps the section in one supplying `send`, a stub `ws`
// (EventTarget) and the connection status. See change: kb-denied-folder-pin-state.
let send: ReturnType<typeof vi.fn<(message: unknown) => void>>;
let ws: EventTarget;
let connection: "connected" | "disconnected";
beforeEach(() => {
  send = vi.fn<(message: unknown) => void>();
  ws = new EventTarget();
  connection = "connected";
});
function Shell({ children }: { children: React.ReactNode }) {
  return (
    <PluginContextProvider send={send} ws={ws as unknown as WebSocket} connectionStatus={connection}>
      {children}
    </PluginContextProvider>
  );
}

function renderSlot(hook?: unknown, store: FolderMenuStore = createFolderMenuStore()) {
  const utils = render(
    <Shell>
      <Router hook={hook as never}>
        <FolderMenuProvider store={store}>
          <CurrentPluginLayer pluginId="kb-plugin">
            <FolderKbSection folder={{ cwd }} />
          </CurrentPluginLayer>
        </FolderMenuProvider>
      </Router>
    </Shell>,
  );
  return { ...utils, store };
}

function renderSlotPlacement(placement?: "sidebar" | "card", store: FolderMenuStore = createFolderMenuStore()) {
  const utils = render(
    <Shell>
      <Router>
        <FolderMenuProvider store={store}>
          <CurrentPluginLayer pluginId="kb-plugin">
            <FolderKbSection folder={{ cwd }} placement={placement} />
          </CurrentPluginLayer>
        </FolderMenuProvider>
      </Router>
    </Shell>,
  );
  return { ...utils, store };
}

/** The folder's single KB menu item, or `undefined` when it has not registered. */
function kbItem(store: FolderMenuStore) {
  const items = store.getItems(cwd).filter((i) => i.id === "kb-reindex");
  expect(items.length).toBeLessThanOrEqual(1);
  return items[0];
}

describe("deriveKbRowState (ordered)", () => {
  it("error wins over not-indexed even when chunks:0", () => {
    expect(deriveKbRowState(stats({ chunks: 0, indexed: false, jobStatus: "error" }))).toBe("error");
  });
  it("indexing outranks the count states", () => {
    expect(deriveKbRowState(stats({ indexing: true }))).toBe("indexing");
  });
  it("not-indexed for a fresh folder", () => {
    expect(deriveKbRowState(stats({ chunks: 0, indexed: false }))).toBe("not-indexed");
  });
  it("stale when drift present", () => {
    expect(deriveKbRowState(stats({ staleCount: 3 }))).toBe("stale");
  });
  it("populated otherwise", () => {
    expect(deriveKbRowState(stats())).toBe("populated");
  });
});

describe("FolderKbSection render", () => {
  it("populated: shows the chunk count and contributes ONE enabled Reindex item", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ chunks: 1247 }));
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-count").textContent).toContain("1,247"));
    await waitFor(() => expect(kbItem(store)?.label).toContain("Reindex"));
    const item = kbItem(store)!;
    expect(item.group).toBe("maintenance");
    expect(item.disabled).toBe(false);
    expect(item.badge).toBeUndefined();
    expect(item.tone).toBe("caution"); // reindex (test-plan #E22)
  });

  it("the pill ROOT exposes no action control of its own (test-plan #E1, #E2)", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ chunks: 1247 }));
    const { getByTestId, queryByTestId } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-count").textContent).toContain("1,247"));
    for (const id of ["folder-kb-reindex", "folder-kb-index-now", "folder-kb-retry"]) {
      expect(queryByTestId(id)).toBeNull();
    }
    const section = getByTestId("folder-kb-section");
    const pill = getByTestId("folder-kb-open-settings");
    // The state-only rule binds the PILL ROOT: nothing interactive may nest
    // inside it. The card placement's sanctioned sibling control lives outside
    // it (asserted separately); the sidebar placement rendered here has none.
    expect(pill.querySelectorAll("button, a, [role='button'], [tabindex]:not([tabindex='-1'])")).toHaveLength(0);
    expect(
      Array.from(section.querySelectorAll("button, a, [role='button'], [tabindex]:not([tabindex='-1'])")),
    ).toEqual([pill]);
  });

  it("F4: the worktree-card placement registers nothing — its scope has no menu", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats());
    const { getByTestId, store } = renderSlotPlacement("card");
    await waitFor(() => expect(getByTestId("folder-kb-open-settings")).toBeTruthy());
    expect(store.getItems(cwd)).toHaveLength(0);
  });

  it("not-indexed: the ONE item reads Index now AND settings stay reachable", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ chunks: 0, indexed: false }));
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("not-indexed"));
    await waitFor(() => expect(kbItem(store)?.label).toContain("Index now"));
    expect(kbItem(store)?.tone).toBe("caution"); // index (test-plan #E22)
    // Settings MUST be reachable so a fresh worktree can define sources.
    expect(getByTestId("folder-kb-open-settings")).toBeTruthy();
  });

  it("E10: error state folds to a single Retry item — no extra index-now or reindex item", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ chunks: 0, indexed: false, jobStatus: "error", lastError: "boom" }));
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("error"));
    // The registration is a passive effect, so it lands a tick after the commit
    // the DOM assertion above observes.
    await waitFor(() => expect(kbItem(store)?.label).toContain("Retry"));
    expect(store.getItems(cwd)).toHaveLength(1);
    expect(kbItem(store)?.tone).toBe("caution"); // retry (test-plan #E22)
    expect(getByTestId("folder-kb-open-settings")).toBeTruthy();
  });

  it("E11: stale shows the inline pill marker AND puts the stale badge on the menu item", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ chunks: 88, staleCount: 3 }));
    const { findByTestId, store } = renderSlot();
    const flag = await findByTestId("folder-kb-stale");
    // Pill = compact fact (count only; full form in sr-only + title); menu badge = full form.
    // See change: fix-slot-pill-legend-and-stale-overflow (test-plan #E8).
    expect(flag.querySelector('[aria-hidden="true"]:not(svg)')?.textContent).toBe("3");
    expect(flag.querySelector(".sr-only")?.textContent).toBe("3 stale");
    await waitFor(() => expect(kbItem(store)?.badge).toBe("3 stale"));
    // Distinct from the folder's plain refresh: it is the KB's own reindex item.
    expect(kbItem(store)!.id).toBe("kb-reindex");
  });

  it("indexing: shows the spinner state", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ indexing: true }));
    const { findByTestId } = renderSlot();
    const row = await findByTestId("folder-kb-section");
    await waitFor(() => expect(row.getAttribute("data-state")).toBe("indexing"));
  });

  it("activating the menu item POSTs to /api/kb/reindex", async () => {
    const fetchMock = mockStats(stats());
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
    const { store } = renderSlot();
    await waitFor(() => expect(kbItem(store)).toBeTruthy());
    act(() => kbItem(store)!.onSelect());
    await waitFor(() =>
      expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("/api/kb/reindex") && (c[1] as RequestInit)?.method === "POST")).toBe(true),
    );
  });

  it("Index now → spinner while indexing, then the populated count (task 2.1)", async () => {
    // 202 on POST; GET returns not-indexed → indexing → settled, so the poll
    // observes indexing:true (unreachable under the old blocking route).
    const seq: KbStats[] = [
      stats({ chunks: 0, indexed: false }),
      stats({ chunks: 0, indexed: false, indexing: true, jobStatus: "running" }),
      stats({ chunks: 0, indexed: false, indexing: true, jobStatus: "running" }),
      stats({ chunks: 512, indexed: true }),
    ];
    let gi = 0;
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") return jsonResp({ status: "running", jobId: "kb-1" });
      return jsonResp(seq[Math.min(gi++, seq.length - 1)]);
    });
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toContain("Index now"));
    act(() => kbItem(store)!.onSelect());
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("indexing"), { timeout: 3000 });
    await waitFor(() => expect(getByTestId("folder-kb-count").textContent).toContain("512"), { timeout: 5000 });
  });

  it("rejected trigger (500) → failed + Retry, and Retry re-fires (task 2.2)", async () => {
    // A cwd-refusal 403 now drives `denied` (kb-denied-folder-pin-state E8); an
    // ordinary rejection keeps the failed + Retry path.
    let posts = 0;
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        posts++;
        return jsonResp({ error: "boom" }, false, 500);
      }
      return jsonResp(stats({ chunks: 0, indexed: false }));
    });
    const { store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toContain("Index now"));
    act(() => kbItem(store)!.onSelect());
    // Trigger reject surfaces the failed state (was silently swallowed before).
    await waitFor(() => expect(kbItem(store)?.label).toContain("Retry"));
    expect(store.getItems(cwd)).toHaveLength(1);
    act(() => kbItem(store)!.onSelect());
    await waitFor(() => expect(posts).toBeGreaterThanOrEqual(2));
  });

  it("Index now → the indexing branch renders synchronously on activation (task 2.1)", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ chunks: 0, indexed: false }));
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toContain("Index now"));
    act(() => kbItem(store)!.onSelect());
    // Optimistic: the indexing state renders in the SAME commit as the activation.
    expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("indexing");
    expect(getByTestId("folder-kb-count").textContent).toContain("indexing");
  });

  it("E19: the disabled window covers the optimistic `pending` span, not only polled indexing (task 2.2)", async () => {
    const fetchMock = mockStats(stats({ chunks: 0, indexed: false }));
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
    const { store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toContain("Index now"));
    expect(kbItem(store)!.disabled).toBe(false);
    act(() => kbItem(store)!.onSelect());
    const posts = () => fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST").length;
    expect(posts()).toBe(1);
    // `pending` is true while `stats.indexing` is still false — the item must
    // already be disabled, or the double-submit guard has a hole.
    await waitFor(() => expect(kbItem(store)?.disabled).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(posts()).toBe(1);
  });

  it("no-flicker handoff: spinner is continuous through 202 → indexing:true → populated (task 2.3)", async () => {
    const seq: KbStats[] = [
      stats({ chunks: 0, indexed: false }),
      stats({ chunks: 0, indexed: false, indexing: true, jobStatus: "running" }),
      stats({ chunks: 777, indexed: true }),
    ];
    let gi = 0;
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST" ? jsonResp({ status: "running", jobId: "kb-1" }, true, 202) : jsonResp(seq[Math.min(gi++, seq.length - 1)]),
    );
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toContain("Index now"));
    const seen = new Set<string>();
    const rec = () => {
      const s = getByTestId("folder-kb-section").getAttribute("data-state");
      if (s) seen.add(s);
    };
    act(() => kbItem(store)!.onSelect());
    rec();
    // Continuous: state stays "indexing" across the handoff and lands on the chunk count.
    await waitFor(() => {
      rec();
      expect(getByTestId("folder-kb-count").textContent).toContain("777");
    }, { timeout: 5000 });
    // The row NEVER reverts to "not-indexed" (Index now) between click and settle.
    expect(seen.has("not-indexed")).toBe(false);
    expect(seen.has("indexing")).toBe(true);
  });

  it("placement=card forwards the flat surface to SlotPill", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats());
    const { getByTestId } = renderSlotPlacement("card");
    await waitFor(() => expect(getByTestId("folder-kb-open-settings")).toBeTruthy());
    const pill = getByTestId("folder-kb-open-settings");
    expect(pill.className).not.toContain("bg-[");
    expect(pill.className).not.toMatch(/shadow-/);
  });

  it("default placement (sidebar) forwards the raised surface", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats());
    const { getByTestId } = renderSlotPlacement();
    await waitFor(() => expect(getByTestId("folder-kb-open-settings")).toBeTruthy());
    const pill = getByTestId("folder-kb-open-settings");
    expect(pill.className).toContain("bg-[var(--bg-secondary)]");
    expect(pill.className).toContain("shadow-[0_1px_2px_var(--shadow-card)]");
  });

  // ── Card-placement sibling reindex control ──────────────────────
  // The card scope has no folder actions menu, so the section renders ONE
  // compact control as a SIBLING of the pill. See change:
  // fix-kb-card-refresh-and-shared-stats (test-plan #E1, #E2, #F3).

  const cardControl = (get: (id: string) => HTMLElement) => get("folder-kb-card-reindex") as HTMLButtonElement;

  it("E1: the sibling control's accessible name follows the KB state", async () => {
    const cases: Array<[Partial<KbStats>, string, boolean]> = [
      [{ chunks: 0, indexed: false, jobStatus: "error", lastError: "boom" }, "Retry", false],
      [{ indexing: true, jobStatus: "running" }, "indexing", true],
      [{ chunks: 0, indexed: false }, "Index now", false],
      [{ chunks: 88, staleCount: 3 }, "Reindex now", false],
      [{ chunks: 88 }, "Reindex now", false],
    ];
    for (const [over, label, disabled] of cases) {
      (globalThis as { fetch?: unknown }).fetch = mockStats(stats(over));
      const { getByTestId, unmount } = renderSlotPlacement("card");
      await waitFor(() => expect(getByTestId("folder-kb-card-reindex").getAttribute("aria-label")).toContain(label));
      const control = cardControl(getByTestId);
      expect(control.disabled).toBe(disabled);
      // Perceivable while disabled: a disabled button swallows the mouse events
      // its own `title` needs, so the wrapper carries the label too.
      expect(control.parentElement?.getAttribute("title")).toContain(label);
      unmount();
      cleanup();
      resetKbStatsStores();
    }
  });

  it("E2: card renders exactly one control OUTSIDE the pill root; sidebar renders none", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ chunks: 12 }));
    const card = renderSlotPlacement("card");
    await waitFor(() => expect(card.getByTestId("folder-kb-card-reindex")).toBeTruthy());
    const section = card.getByTestId("folder-kb-section");
    const pill = card.getByTestId("folder-kb-open-settings");
    const control = card.getByTestId("folder-kb-card-reindex");
    expect(section.querySelectorAll("[data-testid='folder-kb-card-reindex']")).toHaveLength(1);
    // Sibling: outside the pill root, and its wrapper is a direct child of the section.
    expect(pill.contains(control)).toBe(false);
    expect(control.parentElement?.parentElement).toBe(section);
    expect(pill.querySelectorAll("button, a, [role='button'], [tabindex]:not([tabindex='-1'])")).toHaveLength(0);
    card.unmount();
    cleanup();
    resetKbStatsStores();

    (globalThis as { fetch?: unknown }).fetch = mockStats(stats({ chunks: 12 }));
    const sidebar = renderSlotPlacement();
    await waitFor(() => expect(sidebar.getByTestId("folder-kb-open-settings")).toBeTruthy());
    expect(sidebar.queryByTestId("folder-kb-card-reindex")).toBeNull();
  });

  it("F3: activating the sibling control reindexes and never opens settings", async () => {
    const fetchMock = mockStats(stats({ chunks: 12 }));
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
    const { hook, history } = memoryLocation({ path: "/", record: true });
    const { getByTestId } = render(
      <Shell>
        <Router hook={hook as never}>
          <FolderMenuProvider store={createFolderMenuStore()}>
            <CurrentPluginLayer pluginId="kb-plugin">
              <FolderKbSection folder={{ cwd }} placement="card" />
            </CurrentPluginLayer>
          </FolderMenuProvider>
        </Router>
      </Shell>,
    );
    await waitFor(() => expect(getByTestId("folder-kb-card-reindex")).toBeTruthy());
    const before = history.length;
    const control = getByTestId("folder-kb-card-reindex");
    const posts = () => fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST").length;

    // Keyboard first: the pill root's Enter/Space `onKeyDown` must never see
    // these (the control is a sibling, so nothing bubbles into it). jsdom does
    // not synthesize the native button click from keyDown, so the activation
    // itself is asserted through the click a real Enter/Space would produce.
    fireEvent.keyDown(control, { key: "Enter" });
    fireEvent.keyDown(control, { key: " " });
    expect(history.length).toBe(before);
    fireEvent.click(control);
    await waitFor(() => expect(posts()).toBe(1));
    expect(history.length).toBe(before);
    expect(history[history.length - 1]).not.toBe(kbSettingsUrl(cwd));
  });

  it("count opens the KB settings overlay on click", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats());
    const { hook, history } = memoryLocation({ path: "/", record: true });
    const { getByTestId } = renderSlot(hook);
    await waitFor(() => expect(getByTestId("folder-kb-open-settings")).toBeTruthy());
    fireEvent.click(getByTestId("folder-kb-open-settings"));
    expect(history[history.length - 1]).toBe(kbSettingsUrl(cwd));
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// Denied / pinning / missing / no-sources. See change: kb-denied-folder-pin-state
// (design D3–D6, D11; test-plan #E7–#E12, #E25–#E30, #F5–#F7, #X1, #X2).
// ─────────────────────────────────────────────────────────────────────────────
const DENIED = { error: "cwd not allowed", reason: "server reason", hint: "h" };
const statsGets = (m: ReturnType<typeof vi.fn>) =>
  m.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method !== "POST" && String(c[0]).includes("/api/kb/stats")).length;
const postCount = (m: ReturnType<typeof vi.fn>) =>
  m.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST").length;
/** GET answers from `gets` (last repeats); POST → 202. */
function mockSeq(gets: Array<() => Response>) {
  let i = 0;
  const m = vi.fn(async (_url: string, init?: RequestInit) =>
    init?.method === "POST" ? jsonResp({ status: "running", jobId: "kb-1" }, true, 202) : gets[Math.min(i++, gets.length - 1)](),
  );
  (globalThis as { fetch?: unknown }).fetch = m;
  return m;
}
const denied403 = () => jsonResp(DENIED, false, 403);
const ok = (over: Partial<KbStats>) => () => jsonResp(stats(over));
const pinMsg = (paths: string[]) => new MessageEvent("message", { data: JSON.stringify({ type: "pinned_dirs_updated", paths }) });
const PALETTE =
  /\b(?:bg|text|border|ring|from|to|via|fill|stroke|outline|divide)-(?:red|green|blue|yellow|amber|gray|slate|zinc|neutral|stone|emerald|orange|purple|indigo|sky|teal|cyan|lime|pink|rose|violet|fuchsia)-\d+/;
const SNAP: KbStatsSnapshot = { stats: null, loading: false, error: null, reindexError: null, pending: false, denied: false, deniedReason: null, pinPending: false };

describe("FolderKbSection — denied, pinning, missing, no-sources", () => {
  it("E7/E30: precedence — denied outranks everything; pinning is its sub-state; missing outranks a client error", async () => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {}));
    const cases: Array<[Partial<KbStatsSnapshot>, string]> = [
      [{ denied: true, reindexError: "boom" }, "denied"],
      [{ denied: true, pending: true }, "denied"],
      [{ denied: true, stats: null }, "denied"],
      [{ denied: true, pinPending: true }, "pinning"],
      [{ reindexError: "boom", stats: stats({ folderMissing: true }) }, "missing"],
    ];
    for (const [over, expected] of cases) {
      vi.spyOn(getKbStatsStore(cwd), "getSnapshot").mockReturnValue({ ...SNAP, ...over });
      const { getByTestId, unmount } = renderSlot();
      expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe(expected);
      unmount();
      resetKbStatsStores();
    }
  });

  it("E8: a cwd refusal shows a neutral 'not allowed' with a localized tooltip, never 'index failed'", async () => {
    mockSeq([denied403]);
    const { getByTestId } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("denied"));
    const count = getByTestId("folder-kb-count");
    expect(count.textContent).toContain("not allowed");
    expect(count.textContent).not.toContain("index failed");
    // Neutral state word: no severity pill, no palette class (retro-ux-plugin-settings-forms).
    expect(count.querySelector("[class*='--severity-error']")).toBeNull();
    expect(count.innerHTML).not.toMatch(PALETTE);
    const title = getByTestId("folder-kb-open-settings").getAttribute("title");
    expect(title).toBe("Folder not admitted — pin it to enable the knowledge base");
    expect(title).not.toContain("server reason");
  });

  it("E9: denied contributes ONE enabled 'Pin folder' item that sends pin_directory, no reindex", async () => {
    const m = mockSeq([denied403]);
    const { store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toBe("Pin folder"));
    const item = kbItem(store)!;
    expect(store.getItems(cwd)).toHaveLength(1);
    expect(item.icon).toBe(mdiPinOutline);
    expect(item.disabled).toBe(false);
    act(() => item.onSelect());
    expect(send).toHaveBeenCalledWith({ type: "pin_directory", path: cwd });
    expect(postCount(m)).toBe(0);
  });

  it("E10: card control pins — no reindex, no navigation, no menu registration", async () => {
    const m = mockSeq([denied403]);
    const { hook, history } = memoryLocation({ path: "/", record: true });
    const store = createFolderMenuStore();
    const { getByTestId } = render(
      <Shell>
        <Router hook={hook as never}>
          <FolderMenuProvider store={store}>
            <CurrentPluginLayer pluginId="kb-plugin">
              <FolderKbSection folder={{ cwd }} placement="card" />
            </CurrentPluginLayer>
          </FolderMenuProvider>
        </Router>
      </Shell>,
    );
    await waitFor(() => expect(getByTestId("folder-kb-card-reindex").getAttribute("aria-label")).toBe("Pin folder"));
    const before = history.length;
    fireEvent.click(getByTestId("folder-kb-card-reindex"));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ type: "pin_directory", path: cwd });
    expect(postCount(m)).toBe(0);
    expect(history.length).toBe(before);
    expect(store.getItems(cwd)).toHaveLength(0);
  });

  it("E11: offline — pin disabled in both placements with an offline indication; nothing sent", async () => {
    connection = "disconnected";
    mockSeq([denied403]);
    const card = renderSlotPlacement("card");
    await waitFor(() => expect(card.getByTestId("folder-kb-section").getAttribute("data-state")).toBe("denied"));
    const control = card.getByTestId("folder-kb-card-reindex") as HTMLButtonElement;
    expect(control.disabled).toBe(true);
    expect(control.parentElement?.getAttribute("title")).toBe("Pin folder — offline");
    fireEvent.click(control);
    card.unmount();
    const { store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toBe("Pin folder"));
    expect(kbItem(store)!.disabled).toBe(true);
    expect(kbItem(store)!.badge).toBe("offline");
    act(() => kbItem(store)!.onSelect());
    expect(send).not.toHaveBeenCalled();
  });

  it("E12: settings stay reachable from the pill while denied", async () => {
    mockSeq([denied403]);
    const { hook, history } = memoryLocation({ path: "/", record: true });
    const { getByTestId } = renderSlot(hook);
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("denied"));
    fireEvent.click(getByTestId("folder-kb-open-settings"));
    expect(history[history.length - 1]).toBe(kbSettingsUrl(cwd));
  });

  it("F5/X1: pinning disables the control, sends once, elapses back to denied with ONE refetch", async () => {
    const m = mockSeq([denied403]);
    const card = renderSlotPlacement("card");
    const section = () => card.getByTestId("folder-kb-section").getAttribute("data-state");
    await waitFor(() => expect(section()).toBe("denied"));
    const control = () => card.getByTestId("folder-kb-card-reindex") as HTMLButtonElement;
    fireEvent.click(control());
    expect(section()).toBe("pinning");
    expect(card.getByTestId("folder-kb-count").textContent).toContain("pinning");
    expect(control().disabled).toBe(true);
    fireEvent.click(control());
    act(() => getKbStatsStore(cwd).beginPinWait()); // second wait is a no-op
    expect(send).toHaveBeenCalledTimes(1);
    const gets = statsGets(m);
    await waitFor(() => expect(section()).toBe("denied"), { timeout: PIN_GUARD_MS + 2000 });
    expect(statsGets(m)).toBe(gets + 1);
    expect(control().disabled).toBe(false);
  }, PIN_GUARD_MS + 5000);

  it("F6: any pinned_dirs_updated while denied refetches once (no path matching) and leaves denied", async () => {
    const m = mockSeq([denied403, ok({ chunks: 0, indexed: false })]);
    const { getByTestId } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("denied"));
    const gets = statsGets(m);
    act(() => { ws.dispatchEvent(pinMsg(["/other"])); });
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("not-indexed"));
    expect(statsGets(m)).toBe(gets + 1);
  });

  it("F7: an admitted section attaches no message listener and ignores pinned_dirs_updated", async () => {
    const add = vi.spyOn(ws, "addEventListener");
    const m = mockSeq([ok({ chunks: 5 })]);
    const { getByTestId } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("populated"));
    const gets = statsGets(m);
    act(() => { ws.dispatchEvent(pinMsg([cwd])); });
    await new Promise((r) => setTimeout(r, 50));
    expect(statsGets(m)).toBe(gets);
    // Exactly one `message` listener: the provider's own plugin_config_update one.
    expect(add.mock.calls.filter((c) => c[0] === "message")).toHaveLength(1);
  });

  it("X2: a transport failure on the trigger is an error with Retry, not denied", async () => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method === "POST") throw new TypeError("Failed to fetch");
      return jsonResp(stats({ chunks: 0, indexed: false }));
    });
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toBe("Index now"));
    act(() => kbItem(store)!.onSelect());
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("error"));
    await waitFor(() => expect(kbItem(store)?.label).toBe("Retry"));
    expect(getByTestId("folder-kb-count").textContent).not.toContain("not allowed");
  });

  it("E25: a removed folder shows 'folder missing' with a disabled action in both placements", async () => {
    const m = mockSeq([ok({ chunks: 0, indexed: false, folderMissing: true, sourceCount: 0 })]);
    const { getByTestId, store, unmount } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("missing"));
    expect(getByTestId("folder-kb-count").textContent).toContain("folder missing");
    expect(getByTestId("folder-kb-count").querySelector("[class*='--severity-error']")).toBeNull();
    expect(getByTestId("folder-kb-count").innerHTML).not.toMatch(PALETTE);
    await waitFor(() => expect(kbItem(store)?.label).toBe("Folder missing"));
    expect(kbItem(store)!.disabled).toBe(true);
    act(() => kbItem(store)!.onSelect());
    unmount();
    const card = renderSlotPlacement("card");
    await waitFor(() => expect(card.getByTestId("folder-kb-section").getAttribute("data-state")).toBe("missing"));
    const control = card.getByTestId("folder-kb-card-reindex") as HTMLButtonElement;
    expect(control.disabled).toBe(true);
    fireEvent.click(control);
    expect(postCount(m)).toBe(0);
  });

  it("E26: zero sources shows 'no sources' and Configure sources opens settings in both placements", async () => {
    const m = mockSeq([ok({ chunks: 0, indexed: false, sourceCount: 0 })]);
    const { hook, history } = memoryLocation({ path: "/", record: true });
    const { getByTestId, store, unmount } = renderSlot(hook);
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("no-sources"));
    expect(getByTestId("folder-kb-count").textContent).toContain("no sources");
    await waitFor(() => expect(kbItem(store)?.label).toBe("Configure sources"));
    act(() => kbItem(store)!.onSelect());
    expect(history[history.length - 1]).toBe(kbSettingsUrl(cwd));
    unmount();
    const card = memoryLocation({ path: "/", record: true });
    const r = render(
      <Shell>
        <Router hook={card.hook as never}>
          <FolderMenuProvider store={createFolderMenuStore()}>
            <CurrentPluginLayer pluginId="kb-plugin">
              <FolderKbSection folder={{ cwd }} placement="card" />
            </CurrentPluginLayer>
          </FolderMenuProvider>
        </Router>
      </Shell>,
    );
    await waitFor(() => expect(r.getByTestId("folder-kb-card-reindex").getAttribute("aria-label")).toBe("Configure sources"));
    fireEvent.click(r.getByTestId("folder-kb-card-reindex"));
    expect(card.history[card.history.length - 1]).toBe(kbSettingsUrl(cwd));
    expect(postCount(m)).toBe(0);
  });

  it("E27: a failed job on a zero-source folder keeps 'index failed' but offers Configure sources", async () => {
    mockSeq([ok({ chunks: 0, indexed: false, jobStatus: "error", lastError: "x", sourceCount: 0 })]);
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("error"));
    expect(getByTestId("folder-kb-count").textContent).toContain("index failed");
    await waitFor(() => expect(kbItem(store)?.label).toBe("Configure sources"));
  });

  it("E28: zero sources with an existing index keeps the count and offers Configure sources", async () => {
    mockSeq([ok({ chunks: 120, indexed: true, sourceCount: 0 })]);
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-count").textContent).toContain("120"));
    await waitFor(() => expect(kbItem(store)?.label).toBe("Configure sources"));
  });

  it("E29: an old server without the new fields keeps not-indexed + Index now", async () => {
    mockSeq([ok({ chunks: 0, indexed: false })]);
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("not-indexed"));
    await waitFor(() => expect(kbItem(store)?.label).toBe("Index now"));
  });
});


// ── harden-plugin-cwd-admission ──────────────────────────────────────────────

describe("FolderKbSection — transient admission 503", () => {
  const UNAVAILABLE = { error: "cwd-admission-unavailable", retryAfterMs: 1000 };
  const unavailable = () => jsonResp(UNAVAILABLE, false, 503);
  const advance = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  afterEach(() => {
    vi.useRealTimers();
  });

  it("F7: stats 503 then 200 never shows 'not allowed' or 'index failed' and settles to the fresh stats", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    (globalThis as { fetch?: unknown }).fetch = vi
      .fn()
      .mockResolvedValueOnce(unavailable())
      .mockResolvedValue(jsonResp(stats({ chunks: 1247 })));
    const { getByTestId } = renderSlot();
    await advance(0);
    const text = () => getByTestId("folder-kb-section").textContent ?? "";
    expect(getByTestId("folder-kb-section").getAttribute("data-state")).not.toBe("denied");
    expect(text()).not.toContain("not allowed");
    expect(text()).not.toContain("index failed");
    await advance(1000);
    expect(getByTestId("folder-kb-count").textContent).toContain("1,247");
    expect(text()).not.toContain("not allowed");
  });

  it("F8: stats 503 ×4 → the failed state with a Retry action, not denied", async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, "random").mockReturnValue(0.5);
    const fetchMock = vi.fn(async () => unavailable());
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
    const { getByTestId, store } = renderSlot();
    await advance(1000 + 2000 + 4000 + 1000);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("error");
    expect(kbItem(store)?.label).toBe("Retry");
    expect(getByTestId("folder-kb-section").textContent).not.toContain("not allowed");
  });

  it("F9: a 503 on the reindex trigger POST clears the optimistic indicator, shows failed + Retry, and is not auto-retried", async () => {
    const fetchMock = vi.fn(async (_u: string, init?: RequestInit) =>
      init?.method === "POST" ? unavailable() : jsonResp(stats({ chunks: 5 })),
    );
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
    const { getByTestId, store } = renderSlot();
    await waitFor(() => expect(kbItem(store)?.label).toContain("Reindex"));
    act(() => kbItem(store)!.onSelect());
    await waitFor(() => expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("error"));
    expect(kbItem(store)?.label).toBe("Retry");
    expect(getByTestId("folder-kb-section").getAttribute("data-state")).not.toBe("denied");
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchMock.mock.calls.filter((c) => (c[1] as RequestInit | undefined)?.method === "POST")).toHaveLength(1);
  });
});

// test-plan #E21 — state words use tokens + icon; failure and stale are severity pills.
// See change: retro-ux-plugin-settings-forms.
describe("FolderKbSection — token-only state words (E21)", () => {
  const CASES: Array<[string, Partial<KbStatsSnapshot>]> = [
    ["denied", { denied: true }],
    ["pinning", { denied: true, pinPending: true }],
    ["missing", { stats: stats({ folderMissing: true }) }],
    ["indexing", { stats: stats({ indexing: true }) }],
    ["no-sources", { stats: stats({ chunks: 0, indexed: false, sourceCount: 0 }) }],
    ["not-indexed", { stats: stats({ chunks: 0, indexed: false }) }],
    ["error", { stats: stats({ jobStatus: "error" }) }],
    ["stale", { stats: stats({ staleCount: 3 }) }],
    ["populated", { stats: stats() }],
  ];

  it.each(CASES)("%s: no palette class outside SlotPill's glyph chip", (state, over) => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.spyOn(getKbStatsStore(cwd), "getSnapshot").mockReturnValue({ ...SNAP, ...over });
    const { getByTestId } = renderSlotPlacement("card");
    const section = getByTestId("folder-kb-section");
    expect(section.getAttribute("data-state")).toBe(state);
    const clone = section.cloneNode(true) as HTMLElement;
    // SlotPill's own accent classes (glyph chip + hover border) are the documented
    // exception (shared; follow-up) — everything else must be tokens.
    for (const chip of clone.querySelectorAll("span.w-\\[26px\\]")) chip.remove();
    const html = clone.innerHTML.replace(/hover:border-[a-z]+-\d+\/\d+/g, "");
    expect(html).not.toMatch(PALETTE);
    const reindex = getByTestId("folder-kb-card-reindex");
    expect(reindex.className).toContain("h-11 w-11");
    expect(reindex.className).toContain("sm:h-8 sm:w-8");
    expect(reindex.className).toContain("--bg-tertiary");
    expect(reindex.getAttribute("aria-label")).toBeTruthy();
  });

  it("error renders 'index failed' as a severity-error pill", () => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.spyOn(getKbStatsStore(cwd), "getSnapshot").mockReturnValue({ ...SNAP, stats: stats({ jobStatus: "error" }) });
    const { getByTestId } = renderSlot();
    const pill = getByTestId("folder-kb-count").querySelector("span") as HTMLElement;
    expect(pill.textContent).toBe("index failed");
    expect(pill.className).toContain("--severity-error-fg");
  });

  // test-plan #E6 — compact MDI marker: icon + bare count, full text for AT + tooltip.
  // See change: fix-slot-pill-legend-and-stale-overflow.
  it("stale is a compact MDI marker in a severity-warning pill", () => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.spyOn(getKbStatsStore(cwd), "getSnapshot").mockReturnValue({ ...SNAP, stats: stats({ staleCount: 3 }) });
    const { getByTestId } = renderSlot();
    const pill = getByTestId("folder-kb-stale");
    expect(pill.className).toContain("--severity-warning-fg");
    expect(pill.className).toContain("shrink-0");
    expect(pill.getAttribute("title")).toBe("3 stale");
    expect(pill.querySelector("svg path")?.getAttribute("d")).toBe(mdiAlertOutline);
    expect(pill.querySelector('span[aria-hidden="true"]')?.textContent).toBe("3");
    expect(pill.querySelector(".sr-only")?.textContent).toBe("3 stale");
    expect(pill.textContent).not.toContain("⚠");
  });

  // test-plan #E7 — staleCount boundaries.
  it.each([
    [0, null],
    [1, "1"],
    [12345, "12345"],
  ] as const)("stale marker boundary: staleCount %i", (n, visible) => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.spyOn(getKbStatsStore(cwd), "getSnapshot").mockReturnValue({ ...SNAP, stats: stats({ chunks: 19397, staleCount: n }) });
    const { getByTestId, queryByTestId } = renderSlot();
    const marker = queryByTestId("folder-kb-stale");
    if (visible === null) {
      expect(marker).toBeNull();
      expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe("populated");
      return;
    }
    expect(marker?.querySelector('span[aria-hidden="true"]')?.textContent).toBe(visible);
    expect(marker?.querySelector(".sr-only")?.textContent).toBe(`${visible} stale`);
    expect(marker?.className).toContain("shrink-0");
  });

  // test-plan #E9 — numbers never truncate, units do; nothing between marker and pill clips.
  it("numbers are shrink-0, unit words truncate, count wrapper does not clip", () => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {}));
    const spy = vi.spyOn(getKbStatsStore(cwd), "getSnapshot");
    spy.mockReturnValue({ ...SNAP, stats: stats({ chunks: 19397, staleCount: 3 }) });
    const first = renderSlot();
    const chunks = first.getByTestId("folder-kb-chunks");
    expect(chunks.className).toContain("shrink-0");
    expect(chunks.className).toContain("tabular-nums");
    expect(chunks.textContent).toBe((19397).toLocaleString());
    const unit = chunks.nextElementSibling as HTMLElement;
    expect(unit.textContent).toBe("chunks");
    expect(unit.className).toContain("min-w-0");
    expect(unit.className).toContain("truncate");
    const count = first.getByTestId("folder-kb-count");
    expect(count.className).toContain("min-w-0");
    expect(count.className).not.toContain("overflow-hidden");
    expect(first.getByTestId("folder-kb-section").className).toContain("min-w-0");
    cleanup();

    spy.mockReturnValue({ ...SNAP, stats: stats({ files: 412, indexing: true }) });
    const second = renderSlot();
    const files = second.getByTestId("folder-kb-count").querySelector("span.tabular-nums, span > span.tabular-nums") as HTMLElement;
    expect(files.textContent).toBe("412");
    expect(files.className).toContain("shrink-0");
    const filesUnit = files.nextElementSibling as HTMLElement;
    expect(filesUnit.className).toContain("min-w-0");
    expect(filesUnit.className).toContain("truncate");
  });

  // test-plan #E10 — state words / error text sit in an inner truncating span.
  it.each([
    ["denied", { denied: true }, "not allowed"],
    ["pinning", { denied: true, pinPending: true }, "pinning"],
    ["missing", { stats: stats({ folderMissing: true }) }, "folder missing"],
    ["no-sources", { stats: stats({ chunks: 0, indexed: false, sourceCount: 0 }) }, "no sources"],
    ["not-indexed", { stats: stats({ chunks: 0, indexed: false }) }, "not indexed"],
    ["indexing", { stats: stats({ indexing: true }) }, "indexing"],
    ["error", { stats: stats({ jobStatus: "error" }) }, "index failed"],
  ] as Array<[string, Partial<KbStatsSnapshot>, string]>)("%s text truncates inside a min-w-0 parent", (_state, over, text) => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {}));
    vi.spyOn(getKbStatsStore(cwd), "getSnapshot").mockReturnValue({ ...SNAP, ...over });
    const { getByTestId } = renderSlot();
    const inner = [...getByTestId("folder-kb-count").querySelectorAll("span")].find(
      (el) => el.children.length === 0 && el.textContent?.startsWith(text),
    ) as HTMLElement;
    expect(inner).toBeTruthy();
    expect(inner.className).toContain("min-w-0");
    expect(inner.className).toContain("truncate");
    expect((inner.parentElement as HTMLElement).className).toContain("min-w-0");
  });

  it.each(["denied", "missing", "indexing"] as const)("%s word uses --text-secondary", (state) => {
    (globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {}));
    const over: Partial<KbStatsSnapshot> =
      state === "denied" ? { denied: true } : state === "missing" ? { stats: stats({ folderMissing: true }) } : { stats: stats({ indexing: true }) };
    vi.spyOn(getKbStatsStore(cwd), "getSnapshot").mockReturnValue({ ...SNAP, ...over });
    const { getByTestId } = renderSlot();
    const word = getByTestId("folder-kb-count").querySelector("span") as HTMLElement;
    expect(word.className).toContain("text-[var(--text-secondary)]");
    expect(word.querySelector("svg")).toBeTruthy();
  });
});

// ── card stale button (change: redesign-kb-folder-page-and-stale-resolver, design D3, D8) ──────────────
// L1 mirror of test-plan #E40/#E41/#F5: the stale count is its own sibling button on the CARD only,
// in the KB `stale` state or while a resolver runs; the sidebar keeps the in-pill marker.
describe("FolderKbSection — card stale-resolve button", () => {
  const snap = (over: Partial<KbStatsSnapshot>) => vi.spyOn(getKbStatsStore(cwd), "getSnapshot").mockReturnValue({ ...SNAP, ...over });
  const never = () => ((globalThis as { fetch?: unknown }).fetch = vi.fn(() => new Promise<Response>(() => {})));
  const renderCard = (placement: "card" | "sidebar") => {
    const h = createHarness();
    const r = h.render(<FolderKbSection folder={{ cwd }} placement={placement} />);
    return { ...r, h };
  };

  it("E40: absent for denied / missing / error / indexing with retained staleCount:3; present for stale between pill and reindex", () => {
    never();
    const hidden: Array<[string, Partial<KbStatsSnapshot>]> = [
      ["denied", { denied: true, stats: stats({ staleCount: 3 }) }],
      ["missing", { stats: stats({ staleCount: 3, folderMissing: true }) }],
      ["error", { stats: stats({ staleCount: 3, jobStatus: "error" }) }],
      ["indexing", { stats: stats({ staleCount: 3, indexing: true }) }],
    ];
    for (const [state, over] of hidden) {
      snap(over);
      const { getByTestId, queryByTestId } = renderCard("card");
      expect(getByTestId("folder-kb-section").getAttribute("data-state")).toBe(state);
      expect(queryByTestId("kb-stale-resolve"), state).toBeNull();
      cleanup();
      vi.restoreAllMocks();
    }
    snap({ stats: stats({ staleCount: 3 }) });
    const { getByTestId } = renderCard("card");
    const kids = [...getByTestId("folder-kb-section").children].map((el) => el.querySelector("[data-testid]")?.getAttribute("data-testid") ?? el.getAttribute("data-testid"));
    expect(kids.indexOf("kb-stale-resolve")).toBeGreaterThan(kids.indexOf("folder-kb-open-settings"));
    expect(kids.indexOf("kb-stale-resolve")).toBeLessThan(kids.indexOf("folder-kb-card-reindex"));
  });

  it("E41: sidebar keeps folder-kb-stale inside the pill and renders no sibling; the card has the button and no in-pill marker", () => {
    never();
    snap({ stats: stats({ staleCount: 3 }) });
    const side = renderCard("sidebar");
    expect(side.getByTestId("folder-kb-open-settings").contains(side.getByTestId("folder-kb-stale"))).toBe(true);
    expect(side.queryByTestId("kb-stale-resolve")).toBeNull();
    expect(side.queryByTestId("folder-kb-card-reindex")).toBeNull();
    cleanup();
    const card = renderCard("card");
    expect(card.queryByTestId("folder-kb-stale")).toBeNull();
    const btn = card.getByTestId("kb-stale-resolve");
    expect(card.getByTestId("folder-kb-open-settings").contains(btn)).toBe(false);
    expect(btn.getAttribute("aria-label")).toBe("Resolve 3 stale rows");
    expect(btn.getAttribute("title") ?? btn.parentElement?.getAttribute("title")).toBe("Resolve 3 stale rows");
    expect(btn.querySelector("svg path")?.getAttribute("d")).toBe(mdiAlertOutline);
    expect(btn.textContent).toBe("3");
    expect(btn.className).toContain("--severity-warning-fg");
    expect(btn.className).toContain("h-11");
    expect(btn.className).toContain("sm:h-8");
    expect(btn.className).toContain("text-[12px]");
    expect(btn.className).not.toMatch(PALETTE);
    // the pill's accessible title carries "N stale" in both placements
    expect(card.getByTestId("folder-kb-open-settings").getAttribute("title")).toContain("3 stale");
  });

  it("the sidebar pill title also carries 'N stale'", () => {
    never();
    snap({ stats: stats({ staleCount: 3 }) });
    const side = renderCard("sidebar");
    expect(side.getByTestId("folder-kb-open-settings").getAttribute("title")).toContain("3 stale");
  });

  it("clicking the button opens the confirm; it does not open the settings page", async () => {
    snap({ stats: stats({ staleCount: 3 }) });
    (globalThis as { fetch?: unknown }).fetch = vi.fn(async () => jsonResp({ stale: 3, withDiff: 3, noBaseline: 0, agentsFiles: 1, fastModel: "a/b", subagentsInstalled: true, subagentLimit: 8, running: null }));
    const { getByTestId, h } = renderCard("card");
    fireEvent.click(getByTestId("kb-stale-resolve"));
    await waitFor(() => expect(getByTestId("kb-resolve-dialog")).toBeTruthy());
    expect(h.history[h.history.length - 1]).toBe("/");
  });

  it("F5: running without an id → disabled 'Starting…' spinner; with the id → named button that opens the session (no dialog); still rendered at count 0", () => {
    never();
    const spin = (el: HTMLElement) => el.querySelector("svg")?.getAttribute("class") ?? "";
    snap({ stats: stats({ staleCount: 3, resolver: { running: true } }) });
    let r = renderCard("card");
    let btn = r.getByTestId("kb-stale-resolve") as HTMLButtonElement;
    expect(btn.disabled).toBe(true);
    expect(btn.getAttribute("aria-label")).toBe("Starting…");
    expect(spin(btn)).toContain("motion-safe:animate-spin");
    cleanup();

    snap({ stats: stats({ staleCount: 0, resolver: { running: true, sessionId: "s-kb" } }) });
    r = renderCard("card");
    expect(r.getByTestId("folder-kb-section").getAttribute("data-state")).toBe("populated");
    btn = r.getByTestId("kb-stale-resolve") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
    expect(btn.getAttribute("aria-label")).toBe("Resolving stale rows - open the session");
    expect(btn.textContent).toBe("0");
    fireEvent.click(btn);
    expect(r.queryByTestId("kb-resolve-dialog")).toBeNull();
    expect(r.h.history[r.h.history.length - 1]).toBe("/session/s-kb");
    cleanup();

    snap({ stats: stats({ staleCount: 0 }) });
    r = renderCard("card");
    expect(r.queryByTestId("kb-stale-resolve")).toBeNull();
  });

  it("the sidebar menu item carries homePage:true (the Knowledge base page renders the same action)", async () => {
    (globalThis as { fetch?: unknown }).fetch = mockStats(stats());
    const { store, getByTestId } = renderSlot();
    await waitFor(() => expect(getByTestId("folder-kb-count").textContent).toContain("100"));
    await waitFor(() => expect(kbItem(store)).toBeTruthy());
    expect(kbItem(store).homePage).toBe(true);
  });
});
