/**
 * KbFolderPage — the Knowledge base page as a Folder settings page: structure, draft + Save bar contract,
 * sources (pills, ⋮ menu, priority dialog, add + trust flows), bootstrap, the ONE state-varying KB action,
 * the Stale rows item. Replaces the retired `KbSettingsPanel` suites (reindex gate, optimistic machine,
 * four-channel error region) re-expressed against the page.
 * See change: redesign-kb-folder-page-and-stale-resolver (test-plan #E35–#E39, #F11, #F12, #X13, #X14).
 */
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { KbConfigResponse, KbSourceStatus, KbStats, SourceConfig } from "../../shared/kb-plugin-types.js";
import { KbFolderPage } from "../KbFolderPage.js";
import { resetResolverTrackers } from "../kb-resolver-tracker.js";
import { REINDEX_GUARD_MS, resetKbStatsStores } from "../useKbStats.js";
import { createHarness, type Harness, MockDialog } from "./page-harness.js";

beforeEach(() => resetKbStatsStores());
afterEach(() => {
  cleanup();
  resetKbStatsStores();
  resetResolverTrackers();
  vi.restoreAllMocks();
});

// ── fixtures ────────────────────────────────────────────────────
const CWD = "/repo";
const G = "https://github.com/o/r";
const jsonOk = (body: unknown): Response =>
  ({ ok: true, status: 200, headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;
const jsonFail = (body: unknown, status = 500): Response =>
  ({ ok: false, status, headers: new Headers({ "content-type": "application/json" }), json: async () => body }) as unknown as Response;
const htmlFail = (status = 500): Response =>
  ({ ok: false, status, headers: new Headers({ "content-type": "text/html" }), json: async () => ({}) }) as unknown as Response;
const statsBody = (over: Partial<KbStats> = {}): KbStats => ({ files: 12, chunks: 34, indexed: true, staleCount: 0, indexing: false, jobStatus: "idle", sourceCount: 1, ...over });

interface CfgOpts {
  origin?: KbConfigResponse["origin"];
  sources?: SourceConfig[];
  /** Saved specs (what the reindex job walks); defaults to `sources`. */
  specs?: SourceConfig[];
  include?: string[];
  exclude?: string[];
  dbPath?: string;
}
function cfg(o: CfgOpts = {}): KbConfigResponse {
  const sources = o.sources ?? [{ kind: "filesystem", ref: "docs" }];
  return {
    origin: o.origin ?? "project",
    projectPath: "/repo/.pi/dashboard/knowledge_base.json",
    config: {
      sources,
      allSourceSpecs: o.specs ?? sources,
      resolvedSources: [],
      include: o.include ?? ["**/*.md"],
      exclude: o.exclude ?? ["**/node_modules/**"],
      dbPath: o.dbPath ?? "db.sqlite",
    } as unknown as KbConfigResponse["config"],
  };
}

interface Routes {
  config?: KbConfigResponse | (() => Response);
  stats?: () => Response;
  sources?: () => KbSourceStatus[];
  put?: (body: Record<string, unknown>) => Response;
  post?: () => Response;
  trustPost?: () => Response;
  search?: () => Response;
  other?: (url: string, init?: RequestInit) => Response | undefined;
}
function router(o: Routes = {}): ReturnType<typeof vi.fn> {
  const config = o.config ?? cfg();
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: a flat endpoint router for one fetch mock — splitting it would only scatter the route table.
  return vi.fn(async (url: string, init?: RequestInit) => {
    const u = String(url);
    const extra = o.other?.(u, init);
    if (extra) return extra;
    if (u.includes("/api/kb/stats")) return (o.stats ?? (() => jsonOk(statsBody())))();
    if (u.includes("/api/kb/sources")) return jsonOk({ sources: o.sources?.() ?? [] });
    if (u.includes("/api/kb/source-trust")) return (o.trustPost ?? (() => jsonOk({ hash: "h", subject: "s" })))();
    if (u.includes("/api/kb/reindex")) return (o.post ?? (() => jsonOk({ status: "running", jobId: "kb-1" })))();
    if (u.includes("/api/kb/search")) return (o.search ?? (() => jsonOk({ hits: [], tookMs: 4 })))();
    if (u.includes("/api/kb/config") && init?.method === "PUT") {
      return o.put ? o.put(JSON.parse(String(init.body))) : jsonOk(typeof config === "function" ? cfg() : config);
    }
    return typeof config === "function" ? config() : jsonOk(config);
  });
}
const calls = (m: ReturnType<typeof vi.fn>, needle: string, method?: string) =>
  m.mock.calls.filter((c) => String(c[0]).includes(needle) && (method ? (c[1] as RequestInit | undefined)?.method === method : true));
const putBodies = (m: ReturnType<typeof vi.fn>): Array<Record<string, unknown>> =>
  calls(m, "/api/kb/config", "PUT").map((c) => JSON.parse(String((c[1] as RequestInit).body)));

type Mounted = ReturnType<Harness["render"]> & { h: Harness; fetchMock: ReturnType<typeof vi.fn> };
function mount(fetchMock: ReturnType<typeof vi.fn>, o: { cwd?: string; harness?: Harness } = {}): Mounted {
  (globalThis as { fetch?: unknown }).fetch = fetchMock;
  const h = o.harness ?? createHarness();
  const r = h.render(<KbFolderPage cwd={o.cwd ?? CWD} />);
  return Object.assign(r, { h, fetchMock });
}
const ready = (r: Mounted) => waitFor(() => expect(r.getByTestId("kb-sources")).toBeTruthy());
const rows = (r: Mounted) => r.queryAllByTestId("kb-source-row").length;
const typeRef = (r: Mounted, v: string) => fireEvent.change(r.getByTestId("kb-source-input"), { target: { value: v } });
const openAdd = (r: Mounted) => fireEvent.click(r.getByTestId("kb-source-add-open"));
const reindexBtn = (r: Mounted) => r.getByTestId("kb-reindex-now") as HTMLButtonElement;
const choose = (r: Mounted, row: number, item: "priority" | "up" | "down" | "delete") => {
  fireEvent.click(r.getAllByTestId("kb-source-menu")[row]);
  fireEvent.click(r.getByTestId(`kb-source-${item}`));
};

// ── structure ───────────────────────────────────────────────────
describe("page structure (D2)", () => {
  it("renders the root and the groups in order; no Settings file group for a project origin", async () => {
    const r = mount(router());
    await ready(r);
    const root = r.getByTestId("kb-settings-page");
    const order = ["kb-section-index", "kb-section-sources", "kb-section-files", "kb-section-search"].map((id) => r.getByTestId(id));
    for (let i = 1; i < order.length; i++) {
      expect(order[i - 1].compareDocumentPosition(order[i]) & Node.DOCUMENT_POSITION_FOLLOWING, `group ${i}`).toBeTruthy();
    }
    expect(root.contains(order[0])).toBe(true);
    expect(r.queryByTestId("kb-section-bootstrap")).toBeNull();
    // The host owns the frame: the page renders no Save buttons, header or back arrow of its own.
    for (const id of ["kb-save", "kb-save-reindex", "kb-settings-back", "kb-dirty"]) expect(r.queryByTestId(id), id).toBeNull();
  });

  it("F11: no palette class in any state; retired ids absent, kept ids present", async () => {
    const r = mount(
      router({
        config: cfg({ origin: "global", sources: [{ kind: "git", ref: G }] }),
        sources: () => [{ ref: G, kind: "git", files: 0, trusted: false, outside: false }],
        search: () => jsonOk({ hits: [{ root: "docs", path: "docs/a.md", headingPath: "A", chunkId: "c", snippet: "x [y]", score: 1.2, docType: "doc" }], tookMs: 2 }),
      }),
      { cwd: "/repo/.worktrees/x" },
    );
    await waitFor(() => expect(r.getByTestId("kb-source-untrusted")).toBeTruthy());
    fireEvent.change(r.getByTestId("kb-search-input"), { target: { value: "q" } });
    fireEvent.click(r.getByTestId("kb-search-submit"));
    await waitFor(() => expect(r.getByTestId("kb-search-results")).toBeTruthy());
    openAdd(r);
    typeRef(r, "https://github.com/o/other");
    fireEvent.click(r.getByTestId("kb-source-add"));
    expect(r.getByTestId("kb-trust-dialog")).toBeTruthy();
    expect(r.container.ownerDocument.body.innerHTML).not.toMatch(/(text|bg|border)-(red|amber|green|indigo|teal)-[0-9]/);
    for (const id of ["kb-settings-back", "kb-config-origin", "kb-config-count", "kb-save", "kb-save-reindex", "kb-dirty", "kb-bootstrap-note", "kb-source-remove"]) {
      expect(r.queryByTestId(id), `retired ${id}`).toBeNull();
    }
    for (const id of ["kb-settings-page", "kb-reindex-now", "kb-sources", "kb-source-row", "kb-include", "kb-exclude", "kb-dbpath", "kb-test-search", "kb-search-input", "kb-search-lane", "kb-search-limit", "kb-source-trust", "kb-create-config"]) {
      expect(r.queryAllByTestId(id).length, `kept ${id}`).toBeGreaterThan(0);
    }
  });

  it("X13: a failing config GET shows a kit error notice with the message and no dirty Save bar", async () => {
    const r = mount(router({ config: () => jsonFail({ error: "config exploded" }, 500) }));
    const notice = await waitFor(() => r.getByTestId("kb-load-error"));
    expect(notice.textContent).toContain("config exploded");
    expect(notice.getAttribute("role")).toBe("alert");
    expect(r.h.isDirty()).toBe(false);
    expect(r.h.saveLabel()).toBeUndefined();
  });

  it("shows skeleton rows while the config loads", async () => {
    let release!: (r: Response) => void;
    const hang = new Promise<Response>((res) => {
      release = res;
    });
    const r = mount(router({ config: () => hang as unknown as Response }));
    expect(r.getByTestId("kb-page-loading")).toBeTruthy();
    release(jsonOk(cfg()));
    await ready(r);
    expect(r.queryByTestId("kb-page-loading")).toBeNull();
  });
});

// ── draft + Save bar contract ───────────────────────────────────
describe("Save bar label and PUT body (E35)", () => {
  async function editAndSave(origin: KbConfigResponse["origin"], edit: "sources" | "dbPath") {
    const fetchMock = router({ config: cfg({ origin }) });
    const r = mount(fetchMock, { cwd: "/repo/.worktrees/x" });
    await ready(r);
    expect(r.h.isDirty()).toBe(false);
    if (edit === "sources") {
      openAdd(r);
      typeRef(r, "notes");
      fireEvent.click(r.getByTestId("kb-source-add"));
    } else {
      fireEvent.change(r.getByTestId("kb-dbpath"), { target: { value: "other.sqlite" } });
    }
    await waitFor(() => expect(r.h.isDirty()).toBe(true));
    const label = r.h.saveLabel();
    await r.h.save();
    expect(putBodies(fetchMock)).toHaveLength(1);
    return { label, body: putBodies(fetchMock)[0] };
  }

  it("project + sources → 'Save and reindex', reindex:true", async () => {
    const { label, body } = await editAndSave("project", "sources");
    expect(label).toBe("Save and reindex");
    expect(body.reindex).toBe(true);
  });
  it("project + dbPath only → plain Save, no reindex", async () => {
    const { label, body } = await editAndSave("project", "dbPath");
    expect(label).toBeUndefined();
    expect(body).not.toHaveProperty("reindex");
    expect(body.dbPath).toBe("other.sqlite");
  });
  it("global + sources → 'Create settings and save', reindex:true", async () => {
    const { label, body } = await editAndSave("global", "sources");
    expect(label).toBe("Create settings and save");
    expect(body.reindex).toBe(true);
  });
  it("global + dbPath → 'Create settings and save', no reindex", async () => {
    const { label, body } = await editAndSave("global", "dbPath");
    expect(label).toBe("Create settings and save");
    expect(body).not.toHaveProperty("reindex");
  });

  it("the body carries every v1 path field and only a changed-sources save refetches stats after the 300 ms hand-off", async () => {
    const fetchMock = router();
    const r = mount(fetchMock);
    await ready(r);
    await waitFor(() => expect(calls(fetchMock, "/api/kb/stats").length).toBeGreaterThan(0));
    const before = calls(fetchMock, "/api/kb/stats").length;
    openAdd(r);
    typeRef(r, "notes");
    fireEvent.click(r.getByTestId("kb-source-add"));
    await r.h.save();
    expect(Object.keys(putBodies(fetchMock)[0]).sort()).toEqual(["dbPath", "exclude", "include", "reindex", "sources"]);
    await waitFor(() => expect(calls(fetchMock, "/api/kb/stats").length).toBeGreaterThan(before), { timeout: 2000 });
  });

  it("X14: a PUT 400 rejects the commit with the server message and the draft stays dirty", async () => {
    const fetchMock = router({ put: () => jsonFail({ error: "invalid glob" }, 400) });
    const r = mount(fetchMock);
    await ready(r);
    fireEvent.change(r.getByTestId("kb-dbpath"), { target: { value: "other.sqlite" } });
    await waitFor(() => expect(r.h.isDirty()).toBe(true));
    await expect(r.h.save()).rejects.toThrow("invalid glob");
    expect(r.h.isDirty()).toBe(true);
    expect((r.getByTestId("kb-dbpath") as HTMLInputElement).value).toBe("other.sqlite");
  });

  it("reset (Discard) restores the loaded baseline", async () => {
    const r = mount(router());
    await ready(r);
    fireEvent.change(r.getByTestId("kb-dbpath"), { target: { value: "other.sqlite" } });
    await waitFor(() => expect(r.h.isDirty()).toBe(true));
    act(() => [...r.h.drafts.values()][0].reset());
    await waitFor(() => expect(r.h.isDirty()).toBe(false));
    expect((r.getByTestId("kb-dbpath") as HTMLInputElement).value).toBe("db.sqlite");
  });

  it("B3: switching folder drops the previous folder's draft; Save then writes only the new folder's own edits", async () => {
    const A = "/repo/a";
    const B = "/repo/b";
    let releaseB!: (r: Response) => void;
    const heldB = new Promise<Response>((res) => {
      releaseB = res;
    });
    const fetchMock = router({
      other: (u, init) => {
        if (!u.includes("/api/kb/config") || init?.method === "PUT") return undefined;
        return u.includes(encodeURIComponent(A)) ? jsonOk(cfg({ dbPath: "a.sqlite" })) : (heldB as unknown as Response);
      },
    });
    (globalThis as { fetch?: unknown }).fetch = fetchMock;
    let setCwd: (c: string) => void = () => undefined;
    const Switch = () => {
      const [cwd, set] = useState(A);
      setCwd = set;
      return <KbFolderPage cwd={cwd} />;
    };
    const h = createHarness();
    const r = h.render(<Switch />);
    const sourcesShown = () => waitFor(() => expect(r.getByTestId("kb-sources")).toBeTruthy());
    await sourcesShown();
    fireEvent.change(r.getByTestId("kb-dbpath"), { target: { value: "dirty-from-a.sqlite" } });
    await waitFor(() => expect(h.isDirty()).toBe(true));

    act(() => setCwd(B)); // B's config has not arrived yet
    await waitFor(() => expect(r.getByTestId("kb-page-loading")).toBeTruthy());
    expect(h.isDirty()).toBe(false);
    expect(putBodies(fetchMock)).toHaveLength(0);
    await h.save(); // nothing dirty: A's draft is unreachable
    expect(putBodies(fetchMock)).toHaveLength(0);

    releaseB(jsonOk(cfg({ dbPath: "b.sqlite" })));
    await sourcesShown();
    expect((r.getByTestId("kb-dbpath") as HTMLInputElement).value).toBe("b.sqlite");
    expect(h.isDirty()).toBe(false);
  });
});

describe("globs: one per line (E36)", () => {
  it("brace globs stay whole; blank lines and duplicates drop; the field is not dirty from whitespace alone", async () => {
    const fetchMock = router();
    const r = mount(fetchMock);
    await ready(r);
    const include = r.getByTestId("kb-include") as HTMLTextAreaElement;
    expect(include.value).toBe("**/*.md");
    fireEvent.change(include, { target: { value: "**/*.md\n\n" } });
    expect(r.h.isDirty()).toBe(false);
    fireEvent.change(include, { target: { value: "**/*.{md,mdx}\n\n**/*.{md,mdx}" } });
    await waitFor(() => expect(r.h.isDirty()).toBe(true));
    expect(r.h.saveLabel()).toBe("Save and reindex");
    await r.h.save();
    expect(putBodies(fetchMock)[0].include).toEqual(["**/*.{md,mdx}"]);
    expect(putBodies(fetchMock)[0].exclude).toEqual(["**/node_modules/**"]);
  });

  it("a newline typed in the textarea is kept while editing (the draft stores text, not a parsed list)", async () => {
    const r = mount(router());
    await ready(r);
    const exclude = r.getByTestId("kb-exclude") as HTMLTextAreaElement;
    fireEvent.change(exclude, { target: { value: "**/node_modules/**\n" } });
    expect((r.getByTestId("kb-exclude") as HTMLTextAreaElement).value).toBe("**/node_modules/**\n");
  });
});

// ── sources ─────────────────────────────────────────────────────
describe("sources", () => {
  it("E37: one pill per row by precedence; Trust… only on the untrusted ones", async () => {
    const specs: SourceConfig[] = [
      { kind: "git", ref: "https://h/failed" },
      { kind: "git", ref: "https://h/untrusted" },
      { kind: "filesystem", ref: "/elsewhere/docs" },
      { kind: "git", ref: "https://h/trusted" },
      { kind: "filesystem", ref: "docs" },
    ];
    const status: KbSourceStatus[] = [
      { ref: "https://h/failed", kind: "git", files: 0, trusted: false, outside: false, lastStatus: "error", lastError: "clone failed" },
      { ref: "https://h/untrusted", kind: "git", files: 0, trusted: false, outside: false },
      { ref: "/elsewhere/docs", kind: "filesystem", files: 12, trusted: null, outside: true },
      { ref: "https://h/trusted", kind: "git", files: 3, trusted: true, outside: false, revision: "abc123" },
      { ref: "docs", kind: "filesystem", files: 9, trusted: null, outside: false },
    ];
    const r = mount(router({ config: cfg({ sources: specs }), sources: () => status }));
    await waitFor(() => expect(r.getAllByTestId("kb-source-row").length).toBe(5));
    await waitFor(() => expect(r.getByTestId("kb-source-trusted")).toBeTruthy());
    const rowEls = r.getAllByTestId("kb-source-row");
    const pills = rowEls.map((el) => el.querySelectorAll("[data-tone]").length);
    expect(pills).toEqual([1, 1, 1, 1, 0]);
    expect(rowEls[0].querySelector('[data-testid="kb-source-error"]')?.getAttribute("title")).toBe("clone failed");
    expect(rowEls[0].textContent).toContain("Failed");
    expect(rowEls[1].textContent).toContain("Not trusted");
    expect(rowEls[2].textContent).toContain("Outside folder");
    expect(rowEls[3].textContent).toContain("Trusted");
    expect(rowEls[3].textContent).toContain("abc123");
    const trust = rowEls.map((el) => el.querySelector('[data-testid="kb-source-trust"]') !== null);
    expect(trust).toEqual([true, true, false, false, false]);
    // meta line: kind · files
    expect(rowEls[4].textContent).toContain("filesystem");
    expect(rowEls[4].textContent).toContain("9 files");
    expect(rowEls[1].textContent).toContain("not indexed until trusted");
  });

  it("the ⋮ menu offers Set priority…, Move up (not first), Move down (not last) and Remove; each edits the draft", async () => {
    const r = mount(router({ config: cfg({ sources: [{ kind: "filesystem", ref: "a" }, { kind: "filesystem", ref: "b" }, { kind: "filesystem", ref: "c" }] }) }));
    await waitFor(() => expect(rows(r)).toBe(3));
    fireEvent.click(r.getAllByTestId("kb-source-menu")[0]);
    expect(r.queryByTestId("kb-source-up")).toBeNull();
    expect(r.getByTestId("kb-source-down")).toBeTruthy();
    fireEvent.keyDown(r.getByRole("menu"), { key: "Escape" });
    fireEvent.click(r.getAllByTestId("kb-source-menu")[2]);
    expect(r.queryByTestId("kb-source-down")).toBeNull();
    expect(r.getByTestId("kb-source-up")).toBeTruthy();
    fireEvent.keyDown(r.getByRole("menu"), { key: "Escape" });

    choose(r, 0, "down"); // a ↔ b
    await waitFor(() => expect(r.getAllByTestId("kb-source-row")[0].textContent).toContain("b"));
    expect(r.h.isDirty()).toBe(true);
    choose(r, 1, "delete"); // remove a
    await waitFor(() => expect(rows(r)).toBe(2));
  });

  it("a move puts focus back on the moved row's ⋮ trigger (the re-keyed rows remount)", async () => {
    const r = mount(router({ config: cfg({ sources: [{ kind: "filesystem", ref: "a" }, { kind: "filesystem", ref: "b" }] }) }));
    await waitFor(() => expect(rows(r)).toBe(2));
    choose(r, 1, "up"); // b ↔ a
    await waitFor(() => expect(r.getAllByTestId("kb-source-row")[0].textContent).toContain("b"));
    await waitFor(() => expect(document.activeElement).toBe(r.getAllByTestId("kb-source-menu")[0]));
  });

  it("E38: Set priority… takes digits only — '', '1.5', '-1' disable Save; '0' and '7' enable it; the draft priority is saved", async () => {
    const fetchMock = router();
    const r = mount(fetchMock);
    await ready(r);
    choose(r, 0, "priority");
    const input = r.getByTestId("kb-priority-input") as HTMLInputElement;
    expect(input.value).toBe("0");
    const save = () => r.getByTestId("kb-priority-save") as HTMLButtonElement;
    for (const [value, enabled] of [["", false], ["1.5", false], ["-1", false], ["0", true], ["7", true]] as const) {
      fireEvent.change(input, { target: { value } });
      expect(save().disabled, JSON.stringify(value)).toBe(!enabled);
    }
    fireEvent.click(save());
    expect(r.queryByTestId("kb-priority-dialog")).toBeNull();
    await waitFor(() => expect(r.h.isDirty()).toBe(true));
    await r.h.save();
    expect((putBodies(fetchMock)[0].sources as SourceConfig[])[0].priority).toBe(7);
  });

  it("Cancel in the priority dialog changes nothing", async () => {
    const r = mount(router());
    await ready(r);
    choose(r, 0, "priority");
    fireEvent.click(r.getByTestId("kb-priority-cancel"));
    expect(r.queryByTestId("kb-priority-dialog")).toBeNull();
    expect(r.h.isDirty()).toBe(false);
  });

  it("zero saved sources: the empty-state text says nothing will be indexed; legacy specs say 'no sources defined'", async () => {
    const none = mount(router({ config: cfg({ sources: [], specs: [] }), stats: () => jsonOk(statsBody({ sourceCount: 0, chunks: 0, indexed: false })) }));
    await ready(none);
    expect(none.getByText(/nothing will be indexed/)).toBeTruthy();
    cleanup();
    const legacy = mount(router({ config: cfg({ sources: [], specs: [{ kind: "filesystem", ref: "docs" }] }) }));
    await ready(legacy);
    expect(legacy.getByText("(no sources defined)").textContent).not.toContain("nothing will be indexed");
  });
});

// ── add source (ported from KbSourcesSearch) ────────────────────
describe("Add source dialog + KbSourceAdd", () => {
  it("opens from the Sources header action with the kind selector and the input; no row is added by opening", async () => {
    const r = mount(router());
    await ready(r);
    expect(r.queryByTestId("kb-source-add-dialog")).toBeNull();
    openAdd(r);
    expect(r.getByTestId("kb-source-add-dialog")).toBeTruthy();
    for (const k of ["filesystem", "git", "https"]) expect(r.getByTestId(`kb-source-kind-${k}`)).toBeTruthy();
    expect(rows(r)).toBe(1);
  });

  it("E5 Folder mode refuses URL-shaped input with a hint; a plain folder is added and closes the dialog", async () => {
    const r = mount(router());
    await ready(r);
    openAdd(r);
    for (const bad of ["https://x/y", "ssh://h/r"]) {
      typeRef(r, bad);
      fireEvent.click(r.getByTestId("kb-source-add"));
      expect(rows(r), bad).toBe(1);
      expect(r.getByTestId("kb-source-hint").textContent).toMatch(/remote source/i);
    }
    typeRef(r, "npm:pkg");
    fireEvent.click(r.getByTestId("kb-source-add"));
    expect(r.getByTestId("kb-source-hint").textContent).toMatch(/npm/i);
    typeRef(r, "notes");
    fireEvent.click(r.getByTestId("kb-source-add"));
    expect(rows(r)).toBe(2);
    expect(r.queryByTestId("kb-source-add-dialog")).toBeNull();
    expect(r.queryByTestId("kb-trust-dialog")).toBeNull(); // folders need no trust
  });

  it("E6 git host URLs auto-select Git; an arbitrary https URL stays Folder", async () => {
    const r = mount(router());
    await ready(r);
    openAdd(r);
    const pressed = (k: string) => r.getByTestId(`kb-source-kind-${k}`).getAttribute("aria-pressed");
    for (const v of ["https://github.com/o/r", "https://gitlab.com/o/r", "git:h/r", "git@h:r"]) {
      fireEvent.click(r.getByTestId("kb-source-kind-filesystem"));
      typeRef(r, v);
      expect(pressed("git"), v).toBe("true");
    }
    fireEvent.click(r.getByTestId("kb-source-kind-filesystem"));
    typeRef(r, "https://example.org/x.md");
    expect(pressed("filesystem")).toBe("true");
  });

  it("E7 the kind selector sets the source kind: git keeps pin/refresh (no empty subdir), URL is https", async () => {
    const fetchMock = router();
    const r = mount(fetchMock);
    await ready(r);
    openAdd(r);
    fireEvent.click(r.getByTestId("kb-source-kind-git"));
    typeRef(r, "https://h/r.git");
    fireEvent.change(r.getByTestId("kb-source-pin"), { target: { value: "main" } });
    fireEvent.click(r.getByTestId("kb-source-add"));
    fireEvent.click(r.getByTestId("kb-trust-add-untrusted"));
    openAdd(r);
    fireEvent.click(r.getByTestId("kb-source-kind-https"));
    typeRef(r, "https://h/a.tgz");
    fireEvent.click(r.getByTestId("kb-source-add"));
    fireEvent.click(r.getByTestId("kb-trust-add-untrusted"));
    await r.h.save();
    const sources = putBodies(fetchMock)[0].sources as SourceConfig[];
    const git = sources.find((s) => s.ref === "https://h/r.git");
    expect(git).toMatchObject({ kind: "git", pin: "main", refresh: "manual" });
    expect(git).not.toHaveProperty("subdir");
    expect(sources.find((s) => s.ref === "https://h/a.tgz")).toMatchObject({ kind: "https" });
    expect(putBodies(fetchMock)[0]).not.toHaveProperty("trustRefs");
  });

  it("E8 one source per ref: a second source with an existing ref is refused with a hint", async () => {
    const saved: SourceConfig[] = [{ kind: "git", ref: "https://h/r.git", pin: "main" }];
    const r = mount(router({ config: cfg({ sources: saved }) }));
    await ready(r);
    openAdd(r);
    fireEvent.click(r.getByTestId("kb-source-kind-git"));
    typeRef(r, "https://h/r.git");
    fireEvent.click(r.getByTestId("kb-source-add"));
    expect(rows(r)).toBe(1);
    expect(r.getByTestId("kb-source-hint").textContent).toMatch(/one ref is one index root/i);
    expect(r.queryByTestId("kb-trust-dialog")).toBeNull();
  });

  it("E9 without ui:path-picker there is no Browse…, and typing + Add still works", async () => {
    const r = mount(router(), { harness: createHarness({ prims: { "ui:dialog": MockDialog } }) });
    await ready(r);
    openAdd(r);
    expect(r.queryByTestId("kb-source-browse")).toBeNull();
    typeRef(r, "notes");
    fireEvent.click(r.getByTestId("kb-source-add"));
    expect(rows(r)).toBe(2);
  });

  it("Browse… stores an inside folder relative and shows no outside pill", async () => {
    const r = mount(router());
    await ready(r);
    openAdd(r);
    fireEvent.click(r.getByTestId("kb-source-browse"));
    fireEvent.click(r.getByTestId("mock-pick"));
    await waitFor(() => expect(rows(r)).toBe(2));
    expect(r.getAllByTestId("kb-source-row")[1].textContent).toContain("docs/api");
    expect(r.queryByTestId("kb-source-outside")).toBeNull();
  });
});

// ── trust consent ───────────────────────────────────────────────
describe("trust dialog + grants", () => {
  const addGit = (r: Mounted) => {
    openAdd(r);
    typeRef(r, G); // auto-selects Git
    fireEvent.click(r.getByTestId("kb-source-add"));
  };

  it("F12/F1 a remote add opens the trust dialog BEFORE any row is added; Cancel adds nothing", async () => {
    const r = mount(router());
    await ready(r);
    addGit(r);
    expect(rows(r)).toBe(1);
    const d = r.getByTestId("kb-trust-dialog");
    expect(d.textContent).toContain(G);
    expect(r.getByTestId("kb-trust-agent-warning").textContent).toMatch(/agents/i);
    expect(r.getByTestId("kb-trust-global-note").textContent).toMatch(/every folder/i);
    expect(d.textContent).not.toMatch(/cache|ssrf/i);
    fireEvent.click(r.getByTestId("kb-trust-cancel"));
    expect(r.queryByTestId("kb-trust-dialog")).toBeNull();
    expect(rows(r)).toBe(1);
    expect(r.h.isDirty()).toBe(false);
  });

  it("F2 Trust & add sends trustRefs; a response without untrustedRefs shows the trusted pill", async () => {
    let trusted = false;
    const fetchMock = router({
      sources: () => [{ ref: G, kind: "git", files: 0, trusted, outside: false }],
      put: (body) => {
        trusted = true;
        return jsonOk(cfg({ sources: body.sources as SourceConfig[] }));
      },
    });
    const r = mount(fetchMock);
    await ready(r);
    addGit(r);
    fireEvent.click(r.getByTestId("kb-trust-confirm"));
    await r.h.save();
    expect(putBodies(fetchMock)[0].trustRefs).toEqual([G]);
    await waitFor(() => expect(r.getByTestId("kb-source-trusted")).toBeTruthy());
    expect(r.queryByTestId("kb-untrusted-note")).toBeNull();
  });

  it("F2 a response with untrustedRefs shows the not-trusted pill and a message (never claims success)", async () => {
    const fetchMock = router({
      sources: () => [{ ref: G, kind: "git", files: 0, trusted: false, outside: false }],
      put: (body) => jsonOk({ ...cfg({ sources: body.sources as SourceConfig[] }), untrustedRefs: [G] }),
    });
    const r = mount(fetchMock);
    await ready(r);
    addGit(r);
    fireEvent.click(r.getByTestId("kb-trust-confirm"));
    await r.h.save();
    await waitFor(() => expect(r.getByTestId("kb-untrusted-note").textContent).toContain(G));
    await waitFor(() => expect(r.getByTestId("kb-source-untrusted")).toBeTruthy());
  });

  it("F3 Add without trusting → no trustRefs; the saved row offers Trust… which POSTs source-trust and refetches", async () => {
    let trusted = false;
    const fetchMock = router({
      sources: () => [{ ref: G, kind: "git", files: 0, trusted, outside: false }],
      put: (body) => jsonOk(cfg({ sources: body.sources as SourceConfig[] })),
      trustPost: () => {
        trusted = true;
        return jsonOk({ hash: "h", subject: "s" });
      },
    });
    const r = mount(fetchMock);
    await ready(r);
    addGit(r);
    fireEvent.click(r.getByTestId("kb-trust-add-untrusted"));
    await r.h.save();
    expect(putBodies(fetchMock)[0]).not.toHaveProperty("trustRefs");
    await waitFor(() => expect(r.getByTestId("kb-source-untrusted")).toBeTruthy());
    const before = calls(fetchMock, "/api/kb/sources").length;
    fireEvent.click(r.getByTestId("kb-source-trust"));
    expect(r.queryByTestId("kb-trust-add-untrusted")).toBeNull(); // existing row: trust only
    fireEvent.click(r.getByTestId("kb-trust-confirm"));
    await waitFor(() => expect(calls(fetchMock, "/api/kb/source-trust", "POST")).toHaveLength(1));
    expect(JSON.parse(String((calls(fetchMock, "/api/kb/source-trust", "POST")[0][1] as RequestInit).body))).toEqual({ ref: G });
    await waitFor(() => expect(calls(fetchMock, "/api/kb/sources").length).toBeGreaterThan(before));
    await waitFor(() => expect(r.getByTestId("kb-source-trusted")).toBeTruthy());
  });
});

describe("source status refresh points", () => {
  it("F4 /api/kb/sources refetches at mount and after save — never on an idle timer", async () => {
    const fetchMock = router({ put: (body) => jsonOk(cfg({ sources: body.sources as SourceConfig[] })) });
    const r = mount(fetchMock);
    await ready(r);
    await waitFor(() => expect(calls(fetchMock, "/api/kb/sources")).toHaveLength(1));
    await new Promise((res) => setTimeout(res, 1500));
    expect(calls(fetchMock, "/api/kb/sources")).toHaveLength(1);
    openAdd(r);
    typeRef(r, "notes");
    fireEvent.click(r.getByTestId("kb-source-add"));
    await r.h.save();
    await waitFor(() => expect(calls(fetchMock, "/api/kb/sources")).toHaveLength(2));
  });

  it("F4 /api/kb/sources refetches once when a running job settles", async () => {
    let n = 0;
    const seq = [statsBody(), statsBody({ indexing: true, jobStatus: "running" }), statsBody()];
    const fetchMock = router({ stats: () => jsonOk(seq[Math.min(n++, seq.length - 1)]) });
    const r = mount(fetchMock);
    await ready(r);
    await waitFor(() => expect(calls(fetchMock, "/api/kb/sources")).toHaveLength(1));
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false));
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    await waitFor(() => expect(calls(fetchMock, "/api/kb/sources").length).toBeGreaterThanOrEqual(2), { timeout: 8000 });
  }, 15_000);
});

// ── bootstrap ───────────────────────────────────────────────────
describe("Settings file group (E39)", () => {
  it("origin global in a worktree: global note + Create settings + Copy from parent", async () => {
    const r = mount(router({ config: cfg({ origin: "global" }) }), { cwd: "/repo/.worktrees/x" });
    await waitFor(() => expect(r.getByTestId("kb-section-bootstrap")).toBeTruthy());
    expect(r.getByTestId("kb-origin-note").textContent).toBe("Uses your global KB settings.");
    expect(r.getByTestId("kb-create-config")).toBeTruthy();
    expect(r.getByTestId("kb-copy-parent")).toBeTruthy();
    expect(r.getByText("No settings file in this folder")).toBeTruthy();
  });

  it("origin defaults in the repo root: defaults note + Create settings only", async () => {
    const r = mount(router({ config: cfg({ origin: "defaults" }) }), { cwd: "/repo" });
    await waitFor(() => expect(r.getByTestId("kb-section-bootstrap")).toBeTruthy());
    expect(r.getByTestId("kb-origin-note").textContent).toBe("Uses the defaults.");
    expect(r.getByTestId("kb-create-config")).toBeTruthy();
    expect(r.queryByTestId("kb-copy-parent")).toBeNull();
  });

  it("Create settings saves the current fields without reindex", async () => {
    const fetchMock = router({ config: cfg({ origin: "global" }) });
    const r = mount(fetchMock, { cwd: "/repo/.worktrees/x" });
    await waitFor(() => expect(r.getByTestId("kb-create-config")).toBeTruthy());
    fireEvent.click(r.getByTestId("kb-create-config"));
    await waitFor(() => expect(putBodies(fetchMock)).toHaveLength(1));
    expect(putBodies(fetchMock)[0].reindex).toBe(false);
  });

  it("Copy from parent seeds sources/globs from the parent's config and saves with reindex:true", async () => {
    const parentCfg = cfg({ sources: [{ kind: "filesystem", ref: "from-parent" }], include: ["**/*.mdx"], exclude: [] });
    const fetchMock = router({
      config: cfg({ origin: "global" }),
      other: (url) => (url.includes("cwd=%2Frepo&") || url.endsWith("cwd=%2Frepo") ? (url.includes("/api/kb/config") ? jsonOk(parentCfg) : undefined) : undefined),
    });
    const r = mount(fetchMock, { cwd: "/repo/.worktrees/x" });
    await waitFor(() => expect(r.getByTestId("kb-copy-parent")).toBeTruthy());
    fireEvent.click(r.getByTestId("kb-copy-parent"));
    await waitFor(() => expect(putBodies(fetchMock)).toHaveLength(1));
    const body = putBodies(fetchMock)[0];
    expect(body.reindex).toBe(true);
    expect((body.sources as SourceConfig[]).map((s) => s.ref)).toEqual(["from-parent"]);
    expect(body.include).toEqual(["**/*.mdx"]);
  });

  it("a bootstrap failure is shown in the error region", async () => {
    const r = mount(router({ config: cfg({ origin: "global" }), put: () => jsonFail({ error: "no write access" }, 500) }), { cwd: "/repo/.worktrees/x" });
    await waitFor(() => expect(r.getByTestId("kb-create-config")).toBeTruthy());
    fireEvent.click(r.getByTestId("kb-create-config"));
    await waitFor(() => expect(r.getByTestId("kb-settings-error").textContent).toContain("no write access"));
  });
});

// ── the ONE state-varying action (reindex gate + optimistic machine, ported) ─
describe("Index row: one state-varying action", () => {
  const label = (r: Mounted) => reindexBtn(r).textContent;
  it("labels follow the KB state", async () => {
    const cases: Array<[Partial<KbStats>, string, boolean]> = [
      [{}, "Reindex now", false],
      [{ chunks: 0, indexed: false }, "Index now", false],
      [{ jobStatus: "error", lastError: "x" }, "Retry", false],
      [{ indexing: true, jobStatus: "running" }, "indexing…", true],
      [{ sourceCount: 0, chunks: 0, indexed: false }, "Configure sources", false],
      [{ folderMissing: true }, "Folder missing", true],
    ];
    for (const [over, text, disabled] of cases) {
      const r = mount(router({ stats: () => jsonOk(statsBody(over)) }));
      await waitFor(() => expect(label(r), JSON.stringify(over)).toBe(text));
      expect(reindexBtn(r).disabled, text).toBe(disabled);
      cleanup();
      resetKbStatsStores();
    }
  });

  it("Index pill states: Up to date / Indexing N of M / Index failed / Not indexed", async () => {
    const pill = async (over: Partial<KbStats>) => {
      const r = mount(router({ stats: () => jsonOk(statsBody(over)) }));
      await ready(r);
      await waitFor(() => expect(r.getByTestId("kb-row-index").querySelector("[data-tone]")).toBeTruthy());
      const text = r.getByTestId("kb-row-index").querySelector("[data-tone]")?.textContent ?? "";
      cleanup();
      resetKbStatsStores();
      return text;
    };
    expect(await pill({})).toBe("Up to date");
    expect(await pill({ indexing: true, jobStatus: "running", progress: { root: "docs", done: 3, total: 9 } })).toBe("Indexing 3 of 9");
    expect(await pill({ jobStatus: "error", lastError: "x" })).toBe("Index failed");
    expect(await pill({ chunks: 0, indexed: false })).toBe("Not indexed");
  });

  it("the note reads files · chunks from n sources when indexed", async () => {
    const r = mount(router({ stats: () => jsonOk(statsBody({ files: 3897, chunks: 56295, sourceCount: 4 })) }));
    await waitFor(() => expect(r.getByTestId("kb-row-index").textContent).toContain("3,897 files · 56,295 chunks from 4 sources"));
  });

  it("the origin and project path live in the Index group's help tip", async () => {
    const r = mount(router());
    await ready(r);
    fireEvent.click(r.getByTestId("kb-section-index").querySelector("button[aria-label^='About']") as HTMLElement);
    const tip = await waitFor(() => r.getByRole("tooltip"));
    expect(tip.textContent).toContain("/repo/.pi/dashboard/knowledge_base.json");
  });

  it("Configure sources opens the Add source dialog (no reindex)", async () => {
    const fetchMock = router({ stats: () => jsonOk(statsBody({ sourceCount: 0, chunks: 0, indexed: false })) });
    const r = mount(fetchMock);
    await waitFor(() => expect(label(r)).toBe("Configure sources"));
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    expect(r.getByTestId("kb-source-add-dialog")).toBeTruthy();
    expect(calls(fetchMock, "/api/kb/reindex")).toHaveLength(0);
  });

  it("E2: activating rebuilds without saving — POST /reindex exactly once, no PUT", async () => {
    const fetchMock = router();
    const r = mount(fetchMock);
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false));
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    await waitFor(() => expect(calls(fetchMock, "/api/kb/reindex")).toHaveLength(1));
    expect(calls(fetchMock, "/api/kb/config", "PUT")).toHaveLength(0);
  });

  it("F1/F2: optimistic disable on click, and no double POST inside the pending window", async () => {
    const fetchMock = router();
    const r = mount(fetchMock);
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false));
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    expect(reindexBtn(r).disabled).toBe(true);
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    await new Promise((res) => setTimeout(res, 50));
    expect(calls(fetchMock, "/api/kb/reindex")).toHaveLength(1);
  });

  it("F5: a fast job does not wedge — the guard elapses and the action converges to enabled", async () => {
    const r = mount(router({ stats: () => jsonOk(statsBody({ chunks: 9 })) }));
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false));
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    expect(reindexBtn(r).disabled).toBe(true);
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false), { timeout: REINDEX_GUARD_MS + 3000 });
  }, REINDEX_GUARD_MS + 6000);

  it("stats hand-off: disabled while the stats fetch is in flight, enabled once it lands", async () => {
    let resolveStats!: (r: Response) => void;
    const hang = new Promise<Response>((res) => {
      resolveStats = res;
    });
    const r = mount(router({ stats: () => hang as unknown as Response }));
    await ready(r);
    expect(reindexBtn(r).disabled).toBe(true);
    resolveStats(jsonOk(statsBody()));
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false));
  });

  it("F6: state does not leak across folders — cwd B renders enabled with no error from cwd A", async () => {
    const r = mount(router(), { cwd: "/repo/a" });
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false));
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    expect(reindexBtn(r).disabled).toBe(true); // pending on A
    cleanup();
    const b = mount(router(), { cwd: "/repo/b" });
    await waitFor(() => expect(reindexBtn(b).disabled).toBe(false));
    expect(b.queryByTestId("kb-settings-error")).toBeNull();
  });

  it("X1/X2: a trigger rejection is surfaced in kb-settings-error and the action returns to enabled", async () => {
    const r = mount(router({ post: () => jsonFail({ error: "reindex exploded" }, 500) }));
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false));
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    await waitFor(() => expect(r.getByTestId("kb-settings-error").textContent).toContain("reindex exploded"));
    await waitFor(() => expect(label(r)).toBe("Retry"));
    expect(reindexBtn(r).disabled).toBe(false);
  });

  it("X4/X5: a sustained /stats outage is surfaced; a trigger error outranks it", async () => {
    const fetchMock = router({ stats: () => htmlFail(), post: () => jsonFail({ error: "reindex exploded" }, 500) });
    const r = mount(fetchMock);
    await waitFor(() => expect(r.getByTestId("kb-settings-error").textContent).toMatch(/HTTP 500/), { timeout: 8000 });
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    await waitFor(() => expect(r.getByTestId("kb-settings-error").textContent).toContain("reindex exploded"));
  }, 12_000);

  it("X6: a bootstrap error outranks the trigger error", async () => {
    const r = mount(router({ config: cfg({ origin: "global" }), post: () => jsonFail({ error: "reindex exploded" }, 500), put: () => jsonFail({ error: "no write access" }, 500) }));
    await waitFor(() => expect(reindexBtn(r).disabled).toBe(false));
    fireEvent.click(r.getByTestId("kb-reindex-now"));
    await waitFor(() => expect(r.getByTestId("kb-settings-error").textContent).toContain("reindex exploded"));
    fireEvent.click(r.getByTestId("kb-create-config"));
    await waitFor(() => expect(r.getByTestId("kb-settings-error").textContent).toContain("no write access"));
  });
});

// ── Stale rows item ─────────────────────────────────────────────
describe("Stale rows row", () => {
  it("stale: warning pill N stale, the note, and Resolve… which opens the confirm", async () => {
    const r = mount(
      router({
        stats: () => jsonOk(statsBody({ staleCount: 37 })),
        other: (url) =>
          url.includes("/api/kb/stale-summary")
            ? jsonOk({ stale: 37, withDiff: 36, noBaseline: 1, agentsFiles: 14, fastModel: "a/b", subagentsInstalled: true, subagentLimit: 8, running: null })
            : undefined,
      }),
    );
    await waitFor(() => expect(r.getByTestId("kb-row-stale").textContent).toContain("37 stale"));
    expect(r.getByTestId("kb-row-stale").textContent).toContain("Files changed after their AGENTS.md row was checked.");
    expect(r.queryByTestId("kb-resolve-dialog")).toBeNull();
    fireEvent.click(r.getByTestId("kb-resolve-open"));
    // The confirm is a lazy chunk: it mounts after the dynamic import resolves.
    await waitFor(() => expect(r.getByTestId("kb-resolve-dialog")).toBeTruthy());
  });

  it("not stale: 'None' and no button", async () => {
    const r = mount(router());
    await waitFor(() => expect(r.getByTestId("kb-row-stale").textContent).toContain("None"));
    expect(r.queryByTestId("kb-resolve-open")).toBeNull();
  });

  it("running without an id: 'Resolving…', 'Starting…' disabled; with the id 'Open session' navigates and opens no dialog", async () => {
    let body = statsBody({ staleCount: 37, resolver: { running: true } });
    const h = createHarness();
    const r = mount(router({ stats: () => jsonOk(body) }), { harness: h });
    await waitFor(() => expect(r.getByTestId("kb-row-stale").textContent).toContain("Resolving…"));
    const btn = () => r.getByTestId("kb-resolve-open") as HTMLButtonElement;
    expect(btn().textContent).toBe("Starting…");
    expect(btn().disabled).toBe(true);
    expect(r.getByTestId("kb-row-stale").textContent).toContain("A resolver session is running in this folder.");

    body = statsBody({ staleCount: 0, resolver: { running: true, sessionId: "s-kb" } }); // count 0 mid-run: still rendered
    await act(async () => {
      getStore().refetch();
    });
    await waitFor(() => expect(btn().textContent).toBe("Open session"));
    expect(btn().disabled).toBe(false);
    fireEvent.click(btn());
    expect(r.queryByTestId("kb-resolve-dialog")).toBeNull();
    expect(h.history[h.history.length - 1]).toBe("/session/s-kb");

    body = statsBody({ staleCount: 0 });
    await act(async () => {
      getStore().refetch();
    });
    await waitFor(() => expect(r.getByTestId("kb-row-stale").textContent).toContain("None"));
    expect(r.queryByTestId("kb-resolve-open")).toBeNull();
  });
});

import { getKbStatsStore } from "../kb-stats-store.js";

const getStore = () => getKbStatsStore(CWD);
