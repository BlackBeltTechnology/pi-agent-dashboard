/**
 * `checkIndexDrift` rules on synthetic rows (no DOM). Test names carry the test-plan row.
 * See change: settings-search-coverage (tasks 4.2, 4.3).
 */
import { describe, expect, it } from "vitest";
import type { SearchEntry } from "../settings-index-data.js";
import { checkIndexDrift, type DriftLists, type PageRows, type RenderedRow } from "./index-drift-check.js";

const NONE: DriftLists = { RENDERED_ONLY_WHEN: {}, NO_STATIC_ROW: {}, DYNAMIC_OPTIONS: {}, PAGES_WITHOUT_FIELD_ROWS: {} };
const entry = (id: string, page: string, label: string, extra: Partial<SearchEntry> = {}): SearchEntry => ({ id, page, section: "S", label, hint: "", kw: [], ...extra });
const row = (id: string | undefined, label: string, extra: Partial<RenderedRow> = {}): RenderedRow => ({ id, label, options: [], ...extra });
const page = (name: string, rows: RenderedRow[], extraIds: string[] = []): PageRows => ({
  page: name,
  rows,
  testIds: new Set([...rows.flatMap((r) => (r.id ? [r.id] : [])), ...extraIds]),
});
const lists = (over: Partial<DriftLists>): DriftLists => ({ ...NONE, ...over });

describe("checkIndexDrift", () => {
  it("E16 a field row without a test id is named with its label and page", () => {
    const out = checkIndexDrift([page("server", [row(undefined, "Wait up to")])], [], NONE);
    expect(out).toContainEqual(expect.objectContaining({ page: "server", label: "Wait up to", rule: "no-test-id" }));
  });

  it("E17 a row with no index entry names its id and page", () => {
    const out = checkIndexDrift([page("server", [row("server-example", "Example")])], [], NONE);
    expect(out).toEqual([expect.objectContaining({ page: "server", id: "server-example", rule: "no-entry" })]);
  });

  it("E18 a renamed label names both labels; an alt label satisfies it", () => {
    const rows = [page("server", [row("server-replay-mode", "Replay window shape")])];
    const out = checkIndexDrift(rows, [entry("server-replay-mode", "server", "Replay mode")], NONE);
    expect(out).toHaveLength(1);
    expect(out[0].rule).toBe("label");
    expect(out[0].detail).toContain("Replay window shape");
    expect(out[0].detail).toContain("Replay mode");
    expect(checkIndexDrift(rows, [entry("server-replay-mode", "server", "Replay mode", { altLabels: ["Replay window shape"] })], NONE)).toEqual([]);
  });

  it("E19 a missing option is named; a DYNAMIC_OPTIONS row is not compared", () => {
    const rows = [page("server", [row("server-replay-mode", "Replay window shape", { options: ["Recent only", "Newest"] })])];
    const entries = [entry("server-replay-mode", "server", "Replay window shape", { options: ["Recent only"] })];
    const out = checkIndexDrift(rows, entries, NONE);
    expect(out).toEqual([expect.objectContaining({ rule: "option", id: "server-replay-mode" })]);
    expect(out[0].detail).toContain("Newest");
    expect(checkIndexDrift(rows, entries, lists({ DYNAMIC_OPTIONS: { "server-replay-mode": "from data" } }))).toEqual([]);
  });

  it("E20 a row in a block whose entry has no block names the row and both titles", () => {
    const rows = [page("server", [row("server-max-cached", "Sessions kept in memory", { block: "Session memory limits" })])];
    const out = checkIndexDrift(rows, [entry("server-max-cached", "server", "Sessions kept in memory")], NONE);
    expect(out).toEqual([expect.objectContaining({ rule: "block", id: "server-max-cached" })]);
    expect(out[0].detail).toContain("Session memory limits");
    expect(out[0].detail).toContain("(none)");
  });

  it("E21 an orphan entry is named; exception lists and setup / plugin ids are skipped", () => {
    const rows = [page("server", [])];
    expect(checkIndexDrift(rows, [entry("ghost-row", "server", "Ghost")], lists({ PAGES_WITHOUT_FIELD_ROWS: { server: "x" } })))
      .toEqual([expect.objectContaining({ rule: "orphan", id: "ghost-row", page: "server" })]);
    const skipped = [
      entry("ghost-row", "server", "Ghost"),
      entry("setup-x", "setup", "Setup"),
      entry("plugin-a-0", "server", "Plugin"),
      entry("embedded-plugin-b", "server", "Embedded"),
    ];
    expect(checkIndexDrift(rows, skipped, lists({ NO_STATIC_ROW: { "ghost-row": "runtime" }, PAGES_WITHOUT_FIELD_ROWS: { server: "x" } }))).toEqual([]);
  });

  it("E21 an entry may point at any test id on the page (ItemRow, card)", () => {
    const rows = [page("server", [row("server-web-port", "Web port")], ["server-restart"])];
    const entries = [entry("server-web-port", "server", "Web port"), entry("server-restart", "server", "Restart server")];
    expect(checkIndexDrift(rows, entries, NONE)).toEqual([]);
  });

  it("E22 a RENDERED_ONLY_WHEN entry that is rendered is a stale exception", () => {
    const rows = [page("server", [row("server-idle", "Idle for")])];
    const out = checkIndexDrift(rows, [entry("server-idle", "server", "Idle for")], lists({ RENDERED_ONLY_WHEN: { "server-idle": "auto shutdown is on" } }));
    expect(out).toEqual([expect.objectContaining({ rule: "stale-exception", id: "server-idle" })]);
  });

  it("E23 a page with no field rows fails unless listed", () => {
    expect(checkIndexDrift([page("providers", [])], [], NONE)).toEqual([expect.objectContaining({ rule: "empty-page", page: "providers" })]);
    expect(checkIndexDrift([page("providers", [])], [], lists({ PAGES_WITHOUT_FIELD_ROWS: { providers: "data-driven rows" } }))).toEqual([]);
  });

  it("E24 every offender is returned, not just the first", () => {
    const pages = [
      page("server", [row(undefined, "A"), row("server-x", "X")]),
      page("chat", [row("chat-y", "Y")]),
    ];
    expect(checkIndexDrift(pages, [], NONE)).toHaveLength(3);
  });

  it("F3 a non-converging expand is reported for the page", () => {
    const p = { ...page("server", [row("a", "A")]), expandError: "did not converge after 50 clicks" };
    expect(checkIndexDrift([p], [entry("a", "server", "A")], NONE)).toEqual([expect.objectContaining({ rule: "expand", page: "server" })]);
  });
});
