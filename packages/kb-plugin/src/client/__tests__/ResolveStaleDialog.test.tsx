/**
 * ResolveStaleDialog — the confirm before a stale-row resolver session spawns (L1 mirror of test-plan
 * #E16–#E19, #X11, #X12, #F1): facts, effective parallel limit, disabled reasons, retry, 409, and the
 * "no request before Start" rule. Exemplar: KbFolderPage.test.tsx (same harness).
 * See change: redesign-kb-folder-page-and-stale-resolver (design D4, D7).
 */
import { cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KbStaleSummary } from "../../shared/kb-plugin-types.js";
import { resetResolverTrackers, TRACK_MAX_MS } from "../kb-resolver-tracker.js";
import { resetKbStatsStores } from "../kb-stats-store.js";
import { effectiveLimit, ResolveStaleDialog } from "../ResolveStaleDialog.js";
import { createHarness, type Harness } from "./page-harness.js";

beforeEach(() => resetKbStatsStores());
afterEach(() => {
  cleanup();
  resetKbStatsStores();
  resetResolverTrackers();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const json = (body: unknown, status = 200): Response =>
  ({ ok: status < 400, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;
const SUMMARY: KbStaleSummary = {
  stale: 37,
  withDiff: 36,
  noBaseline: 1,
  agentsFiles: 14,
  fastModel: "anthropic/claude-haiku-5-5",
  subagentsInstalled: true,
  subagentLimit: 8,
  running: null,
};
const stats = (over: object = {}) => ({ files: 1, chunks: 5, indexed: true, staleCount: 37, indexing: false, jobStatus: "idle", sourceCount: 1, ...over });

interface Opts {
  summary?: () => Response | Promise<Response>;
  post?: () => Response;
  stats?: () => Response;
  harness?: Harness;
}
function mount(o: Opts = {}) {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.includes("/api/kb/stale-summary")) return (o.summary ?? (() => json(SUMMARY)))();
    if (u.includes("/api/kb/resolve-stale")) return (o.post ?? (() => json({ status: "started", reservation: "r", name: "KB: resolve 36 stale rows" })))();
    if (u.includes("/api/kb/stats")) return (o.stats ?? (() => json(stats())))();
    throw new Error(`unexpected ${u} ${init?.method ?? ""}`);
  });
  (globalThis as { fetch?: unknown }).fetch = f;
  const h = o.harness ?? createHarness();
  const onClose = vi.fn();
  const r = h.render(<ResolveStaleDialog cwd="/repo" onClose={onClose} staleHint={37} />);
  return { r, f, h, onClose };
}
const posts = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => String(c[0]).includes("/api/kb/resolve-stale"));
const summaries = (f: ReturnType<typeof vi.fn>) => f.mock.calls.filter((c) => String(c[0]).includes("/api/kb/stale-summary"));
const start = (r: ReturnType<typeof mount>["r"]) => r.getByTestId("kb-resolve-start") as HTMLButtonElement;
// Ready = the summary answered: the rows fact names the AGENTS.md files only then. The parallel fact
// is no signal (it renders the default cap while loading), and Start is a no-op until ready — waiting
// on it let a slow fetch drop the click (no POST) or read the default "8" (CI flakes F2/F3/E16).
const readyFacts = (r: ReturnType<typeof mount>["r"]) =>
  waitFor(() => expect(r.getByTestId("kb-resolve-facts").textContent).toContain("AGENTS.md files"));

describe("effectiveLimit", () => {
  it("0 (unlimited) → 8; otherwise the smaller of 8 and the limit", () => {
    expect([0, 1, 4, 7, 8, 12].map(effectiveLimit)).toEqual([8, 1, 4, 7, 8, 8]);
  });
});

describe("facts", () => {
  it("E17: title, rows, no-baseline warning, RoleRef fast, nothing committed, Cancel focused", async () => {
    const { r } = mount();
    expect(r.getByRole("dialog").getAttribute("aria-label")).toBe("Resolve 37 stale rows?"); // hint before the answer
    await waitFor(() => expect(r.getByTestId("kb-resolve-facts").textContent).toContain("36 in 14 AGENTS.md files"));
    expect(r.getByTestId("kb-resolve-no-baseline").textContent).toContain("1 without a recorded version - left stale for you to check");
    expect(r.getByTestId("kb-resolve-no-baseline").getAttribute("data-tone")).toBe("warning");
    expect(r.getByTestId("kb-resolve-model").textContent).toBe("anthropic/claude-haiku-5-5"); // provider kept as sr-only text
    expect(r.getByTestId("kb-resolve-body").querySelector("[data-role-ref-token]")?.textContent).toBe("@fast");
    expect(r.getByTestId("kb-resolve-body").textContent).toContain("Nothing is committed");
    expect(r.getByTestId("kb-resolve-body").textContent).toContain("commit it yourself");
    expect(r.getByTestId("kb-resolve-cancel").hasAttribute("autofocus") || document.activeElement === r.getByTestId("kb-resolve-cancel")).toBe(true);
  });

  it("E16: the parallel fact reads 8/1/4/7/8/8 for limits 0/1/4/7/8/12; the raise link only for 1, 4 and 7", async () => {
    const expected: Array<[number, string, boolean]> = [[0, "8", false], [1, "1", true], [4, "4", true], [7, "7", true], [8, "8", false], [12, "8", false]];
    for (const [limit, shown, link] of expected) {
      const { r } = mount({ summary: () => json({ ...SUMMARY, subagentLimit: limit }) });
      await readyFacts(r);
      expect(r.getByTestId("kb-resolve-parallel-count").textContent, `limit ${limit}`).toBe(shown);
      expect(r.queryByTestId("kb-resolve-low-limit") !== null, `link ${limit}`).toBe(link);
      if (link) expect(r.getByTestId("kb-resolve-low-limit").getAttribute("href")).toBe("/settings/plugins/subagents");
      cleanup();
      resetKbStatsStores();
    }
  });

  it("E18: 50 rows → '50'; 51 → '50' and '1 more - run again'", async () => {
    const a = mount({ summary: () => json({ ...SUMMARY, withDiff: 50 }) });
    await waitFor(() => expect(a.r.getByTestId("kb-resolve-facts").textContent).toContain("50 in 14"));
    expect(a.r.queryByTestId("kb-resolve-more")).toBeNull();
    cleanup();
    const b = mount({ summary: () => json({ ...SUMMARY, withDiff: 51 }) });
    await waitFor(() => expect(b.r.getByTestId("kb-resolve-facts").textContent).toContain("50 in 14"));
    expect(b.r.getByTestId("kb-resolve-more").textContent).toBe("1 more - run again");
  });
});

describe("Start session is disabled with a reason (E19)", () => {
  it("counting → disabled; summary failed → error with Retry, Start disabled, Retry issues a new GET (X11)", async () => {
    let n = 0;
    const { r, f } = mount({ summary: () => (n++ === 0 ? json({ error: "triage timed out" }, 504) : json(SUMMARY)) });
    expect(r.getByTestId("kb-resolve-counting").textContent).toBe("Counting…");
    expect(start(r).disabled).toBe(true);
    const failed = await waitFor(() => r.getByTestId("kb-resolve-failed"));
    expect(failed.textContent).toContain("triage timed out");
    expect(start(r).disabled).toBe(true);
    fireEvent.click(r.getByTestId("kb-resolve-failed-retry"));
    await waitFor(() => expect(summaries(f)).toHaveLength(2));
    await waitFor(() => expect(start(r).disabled).toBe(false));
  });

  const blocked: Array<[string, Partial<KbStaleSummary>, string, string | null]> = [
    ["null fast role", { fastModel: null }, "kb-resolve-no-fast", "/settings/default-model"],
    ["withDiff 0", { withDiff: 0 }, "kb-resolve-nothing", null],
    ["subagents not installed", { subagentsInstalled: false }, "kb-resolve-no-subagents", "/settings/add-ons"],
  ];
  for (const [name, over, testId, href] of blocked) {
    it(`${name} → Start disabled with the reason${href ? ` and a link to ${href}` : ""}`, async () => {
      const { r } = mount({ summary: () => json({ ...SUMMARY, ...over }) });
      const reason = await waitFor(() => r.getByTestId(testId));
      expect(start(r).disabled).toBe(true);
      if (href) expect(reason.querySelector("a")?.getAttribute("href")).toBe(href);
    });
  }

  it("subagents unknown (null) → warning, Start stays enabled", async () => {
    const { r } = mount({ summary: () => json({ ...SUMMARY, subagentsInstalled: null }) });
    await waitFor(() => expect(r.getByTestId("kb-resolve-subagents-unknown").getAttribute("data-tone")).toBe("warning"));
    expect(start(r).disabled).toBe(false);
  });

  it("offline shell → alert and Start disabled", async () => {
    const { r } = mount({ harness: createHarness({ connection: "disconnected" }) });
    await readyFacts(r);
    expect(r.getByTestId("kb-resolve-offline").getAttribute("role")).toBe("alert");
    expect(start(r).disabled).toBe(true);
  });

  it("a summary reporting a running resolver shows Already running and blocks Start", async () => {
    const { r } = mount({ summary: () => json({ ...SUMMARY, running: { sessionId: "s-kb" } }) });
    await waitFor(() => expect(r.getByTestId("kb-resolve-already-running").textContent).toContain("Already running"));
    expect(start(r).disabled).toBe(true);
  });
});

describe("Cancel / Escape send no resolve-stale request (E17)", () => {
  it("Cancel and the dialog's close both only call onClose", async () => {
    const { r, f, onClose } = mount();
    await readyFacts(r);
    fireEvent.click(r.getByTestId("kb-resolve-cancel"));
    fireEvent.click(r.getByTestId("kb-resolve-dialog-x"));
    expect(onClose).toHaveBeenCalledTimes(2);
    expect(posts(f)).toHaveLength(0);
  });
});

describe("Start", () => {
  it("X12: a 409 { running } shows Already running with Open session; no toast, no tracker", async () => {
    const { r, h, onClose } = mount({ post: () => json({ running: { sessionId: "s-kb" } }, 409) });
    await readyFacts(r);
    fireEvent.click(start(r));
    const note = await waitFor(() => r.getByTestId("kb-resolve-already-running"));
    expect(note.textContent).toContain("Already running");
    expect(h.toast).not.toHaveBeenCalled();
    fireEvent.click(r.getByTestId("kb-resolve-open-session"));
    expect(onClose).toHaveBeenCalled();
    expect(h.history[h.history.length - 1]).toBe("/session/s-kb");
  });

  it("a failed start (412) shows the server message and keeps the dialog", async () => {
    const { r, onClose } = mount({ post: () => json({ error: "no fast role" }, 412) });
    await readyFacts(r);
    fireEvent.click(start(r));
    await waitFor(() => expect(r.getByTestId("kb-resolve-start-error").textContent).toBe("no fast role"));
    expect(onClose).not.toHaveBeenCalled();
  });

  it("F1: success closes the dialog, does not navigate, shows no toast before the id, then a toast with Open → /session/s-kb", async () => {
    let id: string | undefined;
    const { r, h, onClose, f } = mount({ stats: () => json(stats({ resolver: id ? { running: true, sessionId: id } : { running: true } })) });
    await readyFacts(r);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    fireEvent.click(start(r));
    await vi.waitFor(() => expect(posts(f)).toHaveLength(1));
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(h.history).toEqual(["/"]); // no navigation
    await vi.advanceTimersByTimeAsync(3000);
    expect(h.toast).not.toHaveBeenCalled();
    id = "s-kb";
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.toast).toHaveBeenCalledTimes(1);
    const t = h.toast.mock.calls[0][0];
    expect(t.text).toBe('Started "KB: resolve 36 stale rows"');
    expect(t.noAutoDismiss).toBe(true);
    t.action?.onClick();
    expect(h.history[h.history.length - 1]).toBe("/session/s-kb");
  });

  it("F2: the toast still appears after the dialog (the starter) unmounted", async () => {
    let id: string | undefined;
    const { r, h, f } = mount({ stats: () => json(stats({ resolver: id ? { running: true, sessionId: id } : { running: true } })) });
    await readyFacts(r);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    fireEvent.click(start(r));
    await vi.waitFor(() => expect(posts(f)).toHaveLength(1));
    r.unmount(); // navigate away: the dialog and its page are gone
    id = "s-kb";
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.toast).toHaveBeenCalledTimes(1);
  });

  it("F3: no id for 30 s → one toast without an action saying it will appear in the folder's sessions", async () => {
    const { r, h, f } = mount({ stats: () => json(stats({ resolver: { running: true } })) });
    await readyFacts(r);
    vi.useFakeTimers({ toFake: ["setInterval", "clearInterval", "setTimeout", "clearTimeout", "Date"] });
    fireEvent.click(start(r));
    await vi.waitFor(() => expect(posts(f)).toHaveLength(1));
    await vi.advanceTimersByTimeAsync(TRACK_MAX_MS + 1000);
    expect(h.toast).toHaveBeenCalledTimes(1);
    const t = h.toast.mock.calls[0][0];
    expect(t.action).toBeUndefined();
    expect(t.text).toContain("it will appear in the folder's sessions");
  });
});
