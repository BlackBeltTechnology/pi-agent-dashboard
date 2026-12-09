/**
 * Test-search panel (`KbTestSearch`). See change: improve-kb-settings-sources-and-search (test-plan F6–F9).
 *
 * The source-add, trust-consent and per-source-status suites that lived here were re-expressed against the
 * Folder settings page in `KbFolderPage.test.tsx`. See change: redesign-kb-folder-page-and-stale-resolver.
 */
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KbSearchHit, KbSearchResponse } from "../../shared/kb-plugin-types.js";
import { KbTestSearch } from "../KbTestSearch.js";
import { resetKbStatsStores } from "../useKbStats.js";

beforeEach(() => resetKbStatsStores());
afterEach(() => {
  cleanup();
  resetKbStatsStores();
  vi.restoreAllMocks();
});

const jsonOk = (body: unknown): Response =>
  ({ ok: true, headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;
const jsonFail = (body: unknown, status = 500): Response =>
  ({ ok: false, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;
type Q = ReturnType<typeof render>;

// ── test search ─────────────────────────────────────────────────
describe("KbTestSearch", () => {
  const hit = (over: Partial<KbSearchHit> = {}): KbSearchHit => ({
    root: "docs",
    path: "docs/a.md",
    headingPath: "A > B",
    chunkId: "c1",
    snippet: "see [bridge] here",
    score: 1.5,
    docType: "doc" as const,
    ...over,
  });
  const searchFetch = (res: () => Response) => {
    const m = vi.fn(async (_url: string) => res());
    (globalThis as { fetch?: unknown }).fetch = m;
    return m;
  };
  const run = (r: Q, q = "bridge") => {
    fireEvent.change(r.getByTestId("kb-search-input"), { target: { value: q } });
    fireEvent.click(r.getByTestId("kb-search-submit"));
  };

  it("F6 match markers render as <mark> text; hostile snippet markup stays inert text", async () => {
    searchFetch(() => jsonOk({ hits: [hit({ snippet: "<img src=x onerror=alert(1)> [bridge]" })], tookMs: 3 } satisfies KbSearchResponse));
    const r = render(<KbTestSearch cwd="/repo" dirty={false} />);
    run(r);
    await waitFor(() => expect(r.getByTestId("kb-search-snippet")).toBeTruthy());
    const snip = r.getByTestId("kb-search-snippet");
    expect(snip.querySelector("img")).toBeNull();
    expect(snip.textContent).toContain("<img");
    expect(snip.querySelector("mark")?.textContent).toBe("bridge");
  });

  it("F7 dirty notice / needsReindex / empty / error (query input keeps its value)", async () => {
    const dirty = render(<KbTestSearch cwd="/repo" dirty />);
    expect(dirty.getByTestId("kb-search-dirty")).toBeTruthy();
    cleanup();

    searchFetch(() => jsonOk({ hits: [], tookMs: 1, needsReindex: true }));
    let r = render(<KbTestSearch cwd="/repo" dirty={false} />);
    run(r);
    await waitFor(() => expect(r.getByTestId("kb-search-needs-reindex")).toBeTruthy());
    cleanup();

    searchFetch(() => jsonOk({ hits: [], tookMs: 1 }));
    r = render(<KbTestSearch cwd="/repo" dirty={false} />);
    run(r);
    await waitFor(() => expect(r.getByTestId("kb-search-empty")).toBeTruthy());
    cleanup();

    searchFetch(() => jsonFail({ error: "boom" }, 500));
    r = render(<KbTestSearch cwd="/repo" dirty={false} />);
    run(r, "keep me");
    await waitFor(() => expect(r.getByTestId("kb-search-error").textContent).toContain("boom"));
    expect((r.getByTestId("kb-search-input") as HTMLInputElement).value).toBe("keep me");
  });

  it("F8 request carries q, limit and docType — never verdicts; summary shows count and ms", async () => {
    const m = searchFetch(() => jsonOk({ hits: [hit(), hit({ chunkId: "c2", path: "docs/b.md" })], tookMs: 7 }));
    const r = render(<KbTestSearch cwd="/repo" dirty={false} />);
    fireEvent.change(r.getByTestId("kb-search-lane"), { target: { value: "agents" } });
    fireEvent.change(r.getByTestId("kb-search-limit"), { target: { value: "20" } });
    run(r);
    await waitFor(() => expect(r.getByTestId("kb-search-summary").textContent).toMatch(/2.*7/));
    const url = String((m.mock.calls as unknown as string[][])[0][0]);
    expect(url).toContain("q=bridge&limit=20&docType=agents");
    expect(url).not.toContain("verdicts");
  });

  it("F9 activating a hit copies its path and confirms transiently", async () => {
    searchFetch(() => jsonOk({ hits: [hit({ path: "docs/a.md" })], tookMs: 1 }));
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const r = render(<KbTestSearch cwd="/repo" dirty={false} />);
    run(r);
    await waitFor(() => expect(r.getByTestId("kb-search-hit")).toBeTruthy());
    fireEvent.click(r.getByTestId("kb-search-hit"));
    expect(writeText).toHaveBeenCalledWith("docs/a.md");
    await waitFor(() => expect(r.getByTestId("kb-search-copied")).toBeTruthy());
  });

  // See change: audit-plugin-bundles-non-secure-context (test-plan #F1–#F4, #X1).
  const stubExec = (impl: () => boolean) => {
    (document as unknown as { execCommand: unknown }).execCommand = vi.fn(impl);
  };
  const noClipboard = () => Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
  const showHits = async (hits: KbSearchHit[]) => {
    searchFetch(() => jsonOk({ hits, tookMs: 1 }));
    const r = render(<KbTestSearch cwd="/repo" dirty={false} />);
    run(r);
    await waitFor(() => expect(r.getAllByTestId("kb-search-hit").length).toBe(hits.length));
    return r;
  };

  it("F1 copy failure shows a polite failure indicator, never 'copied'", async () => {
    noClipboard();
    stubExec(() => false);
    const r = await showHits([hit()]);
    fireEvent.click(r.getByTestId("kb-search-hit"));
    const failed = await waitFor(() => r.getByTestId("kb-search-copy-failed"));
    expect(failed.getAttribute("aria-live")).toBe("polite");
    expect(r.queryByTestId("kb-search-copied")).toBeNull();
  });

  it("F2 execCommand fallback reports copied", async () => {
    noClipboard();
    stubExec(() => true);
    const r = await showHits([hit()]);
    fireEvent.click(r.getByTestId("kb-search-hit"));
    await waitFor(() => expect(r.getByTestId("kb-search-copied")).toBeTruthy());
    expect(r.queryByTestId("kb-search-copy-failed")).toBeNull();
  });

  it("F3 the copied confirmation clears after 1500 ms", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => {}) }, configurable: true });
    const r = await showHits([hit()]);
    vi.useFakeTimers({ toFake: ["setTimeout"] });
    try {
      fireEvent.click(r.getByTestId("kb-search-hit"));
      await vi.waitFor(() => expect(r.getByTestId("kb-search-copied")).toBeTruthy());
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(r.queryByTestId("kb-search-copied")).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("F4 latest click wins: a late failure of an earlier copy is ignored", async () => {
    stubExec(() => false);
    let rejectA!: (e: unknown) => void;
    let resolveB!: () => void;
    const writeText = vi
      .fn()
      .mockImplementationOnce(() => new Promise<void>((_, rej) => (rejectA = rej)))
      .mockImplementationOnce(() => new Promise<void>((res) => (resolveB = res)));
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    const r = await showHits([hit({ chunkId: "a", path: "docs/a.md" }), hit({ chunkId: "b", path: "docs/b.md" })]);
    const [a, b] = r.getAllByTestId("kb-search-hit");
    fireEvent.click(a);
    fireEvent.click(b);
    await act(async () => resolveB());
    await waitFor(() => expect(r.getByTestId("kb-search-copied")).toBeTruthy());
    await act(async () => rejectA(new Error("late")));
    expect(r.getByTestId("kb-search-copied")).toBeTruthy();
    expect(r.queryByTestId("kb-search-copy-failed")).toBeNull();
  });

  it("X1 rejected writeText plus throwing execCommand → failure indicator, no unhandled rejection", async () => {
    Object.defineProperty(navigator, "clipboard", { value: { writeText: vi.fn(async () => { throw new DOMException("no", "NotAllowedError"); }) }, configurable: true });
    stubExec(() => {
      throw new Error("boom");
    });
    const r = await showHits([hit()]);
    fireEvent.click(r.getByTestId("kb-search-hit"));
    await waitFor(() => expect(r.getByTestId("kb-search-copy-failed")).toBeTruthy());
  });
});
