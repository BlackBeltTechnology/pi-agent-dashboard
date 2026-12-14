/**
 * Row-state precedence with `busy` (a live short-lived writer elsewhere), `owned` (a long-lived CodeGraph process owns the
 * index) and the last-place "set up" hint (test-plan #E21, seam: `deriveRowState`; exemplar `row-state.test.ts`).
 * See change: codegraph-project-config-wizard (tasks 3.1, 3.5).
 */
import { describe, expect, it } from "vitest";
import type { CodegraphBinaryState, CodegraphStatus } from "../../shared/codegraph-plugin-types.js";
import { actionFor, deriveRowState, type RowInputs, showSetupHint } from "../row-state.js";

const OK: CodegraphBinaryState = { available: true, path: "/b", rung: "path", version: "1", rejected: [] };
const NONE: CodegraphBinaryState = { available: false, reason: "r", installHint: "h", rejected: [] };
const INDEX = { initialized: true, ready: true, rebuildInProgress: false, fileCount: 1, nodeCount: 1, lastIndexed: null, pending: { added: 0, modified: 0, removed: 0 }, pendingTotal: 0, languages: [] };
const st = (over: Partial<CodegraphStatus> = {}): CodegraphStatus => ({ folderMissing: false, index: INDEX, indexing: false, jobStatus: "idle", ...over });
const inp = (over: Partial<RowInputs> = {}): RowInputs => ({ binary: OK, binaryError: null, status: st(), denied: false, statusError: null, ...over });

const SHORT = { lockHolder: { pid: 42, kind: "short-lived" as const } };
const LONG = { lockHolder: { pid: 43, kind: "long-lived" as const } };
const FAILED = { jobStatus: "error" as const, lastError: "exit-nonzero" };
const REBUILD = { index: { ...INDEX, ready: false, rebuildInProgress: true } };

describe("busy / owned join the existing order", () => {
  it("a live short-lived holder is busy; a long-lived holder is owned", () => {
    expect(deriveRowState(inp({ status: st(SHORT) }))).toBe("busy");
    expect(deriveRowState(inp({ status: st(LONG) }))).toBe("owned");
  });

  it("busy beats rebuildInProgress (the other process's rebuild is why we are waiting)", () => {
    expect(deriveRowState(inp({ status: st({ ...REBUILD, ...SHORT }) }))).toBe("busy");
    expect(deriveRowState(inp({ status: st(REBUILD) }))).toBe("indexing");
  });

  it("a running job of ours is still indexing; busy or owned never hides it", () => {
    expect(deriveRowState(inp({ status: st({ indexing: true, jobStatus: "running", ...SHORT }) }))).toBe("indexing");
    expect(deriveRowState(inp({ status: st({ indexing: true, jobStatus: "running", ...LONG }) }))).toBe("indexing");
  });

  it("busy hides a stale error (job error or recorded failure)", () => {
    expect(deriveRowState(inp({ status: st({ ...FAILED, ...SHORT }) }))).toBe("busy");
    expect(deriveRowState(inp({ status: st({ lastFailure: { at: "2026-01-01T00:00:00Z", code: "exit-nonzero" }, ...SHORT }) }))).toBe("busy");
    expect(deriveRowState(inp({ status: st({ ...FAILED, ...LONG }) }))).toBe("owned");
  });

  it("a job that ended busy is not a failure: with the holder gone the index state shows", () => {
    expect(deriveRowState(inp({ status: st({ jobStatus: "error", lastError: "busy" }) }))).toBe("fresh");
    expect(deriveRowState(inp({ status: st({ jobStatus: "error", lastError: "busy", index: null }) }))).toBe("not-indexed");
  });

  it("an error with no live holder is still error (job failure or shared-record failure)", () => {
    expect(deriveRowState(inp({ status: st(FAILED) }))).toBe("error");
    expect(deriveRowState(inp({ status: st({ lastFailure: { at: "2026-01-01T00:00:00Z", op: "init", stderr: "x" } }) }))).toBe("error");
  });

  it("the existing order holds: denied > not-installed > loading > missing > the folder states", () => {
    expect(deriveRowState(inp({ denied: true, binary: NONE, status: st(SHORT) }))).toBe("denied");
    expect(deriveRowState(inp({ binary: NONE, status: st(SHORT) }))).toBe("not-installed");
    expect(deriveRowState(inp({ binary: null, status: st(SHORT) }))).toBe("loading");
    expect(deriveRowState(inp({ status: null }))).toBe("loading");
    expect(deriveRowState(inp({ status: st({ folderMissing: true, index: null, ...SHORT }) }))).toBe("missing");
  });

  it("the hint field never changes the derived state (it is last)", () => {
    for (const over of [{}, SHORT, LONG, FAILED, REBUILD, { index: null }]) {
      expect(deriveRowState(inp({ status: st({ hasConfig: false, ...over }) }))).toBe(deriveRowState(inp({ status: st({ hasConfig: true, ...over }) })));
    }
  });
});

describe("showSetupHint — last, and only on a folder state of a known unconfigured project", () => {
  it("shown for every folder state while hasConfig is false", () => {
    for (const over of [{}, { index: { ...INDEX, pendingTotal: 2 } }, { index: null }, SHORT, LONG, FAILED, { indexing: true, jobStatus: "running" as const }]) {
      const status = st({ hasConfig: false, ...over });
      expect(showSetupHint(deriveRowState(inp({ status })), status), JSON.stringify(over)).toBe(true);
    }
  });

  it("hidden once configured, and while unknown (older server) — never guessed", () => {
    const configured = st({ hasConfig: true });
    expect(showSetupHint(deriveRowState(inp({ status: configured })), configured)).toBe(false);
    const unknown = st();
    expect(showSetupHint(deriveRowState(inp({ status: unknown })), unknown)).toBe(false);
  });

  it("hidden whenever a higher row state replaces the folder axis (denied, not-installed, loading, missing)", () => {
    const status = st({ hasConfig: false });
    expect(showSetupHint("denied", status)).toBe(false);
    expect(showSetupHint("not-installed", status)).toBe(false);
    expect(showSetupHint("loading", status)).toBe(false);
    expect(showSetupHint("missing", st({ hasConfig: false, folderMissing: true }))).toBe(false);
    expect(showSetupHint("fresh", null)).toBe(false);
  });
});

describe("actionFor busy / owned — Retry stays enabled", () => {
  it("retries with `index` when an index exists on disk, else `init`", () => {
    expect(actionFor("busy", st(SHORT))).toEqual({ kind: "job", job: "index", label: "retry" });
    expect(actionFor("owned", st({ ...LONG, index: null }))).toEqual({ kind: "job", job: "init", label: "retry" });
  });
});
