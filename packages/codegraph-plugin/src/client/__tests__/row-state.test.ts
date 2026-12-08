/**
 * Ordered two-axis derivation (host binary × folder index) and the one-action table (task 5.4).
 * See change: add-codegraph-code-plane.
 */
import { describe, expect, it } from "vitest";
import type { CodegraphBinaryState, CodegraphStatus } from "../../shared/codegraph-plugin-types.js";
import { actionFor, deriveRowState, type RowInputs } from "../row-state.js";

const OK: CodegraphBinaryState = { available: true, path: "/b", rung: "path", version: "1", rejected: [] };
const NONE: CodegraphBinaryState = { available: false, reason: "r", installHint: "h", rejected: [] };
const INDEX = { initialized: true, ready: true, rebuildInProgress: false, fileCount: 1, nodeCount: 1, lastIndexed: null, pending: { added: 0, modified: 0, removed: 0 }, pendingTotal: 0, languages: [] };
const st = (over: Partial<CodegraphStatus> = {}): CodegraphStatus => ({ folderMissing: false, index: INDEX, indexing: false, jobStatus: "idle", ...over });
const inp = (over: Partial<RowInputs> = {}): RowInputs => ({ binary: OK, binaryError: null, status: st(), denied: false, statusError: null, ...over });

describe("deriveRowState", () => {
  it("fresh / stale / not-indexed / indexing", () => {
    expect(deriveRowState(inp())).toBe("fresh");
    expect(deriveRowState(inp({ status: st({ index: { ...INDEX, pendingTotal: 3 } }) }))).toBe("stale");
    expect(deriveRowState(inp({ status: st({ index: null }) }))).toBe("not-indexed");
    expect(deriveRowState(inp({ status: st({ indexing: true, jobStatus: "running" }) }))).toBe("indexing");
  });

  it("the host axis outranks the folder axis: no binary ⇒ not-installed whatever the index says", () => {
    expect(deriveRowState(inp({ binary: NONE }))).toBe("not-installed");
    expect(deriveRowState(inp({ binary: NONE, status: st({ indexing: true }) }))).toBe("not-installed");
  });

  it("an interrupted build (initialized but not ready) is not-indexed, never fresh", () => {
    expect(deriveRowState(inp({ status: st({ index: { ...INDEX, ready: false } }) }))).toBe("not-indexed");
  });

  it("a rebuild reported by the index itself is indexing", () => {
    expect(deriveRowState(inp({ status: st({ index: { ...INDEX, ready: false, rebuildInProgress: true } }) }))).toBe("indexing");
  });

  it("a failed job is error; a running job hides a stale error", () => {
    expect(deriveRowState(inp({ status: st({ jobStatus: "error", lastError: "lock-held" }) }))).toBe("error");
    expect(deriveRowState(inp({ status: st({ indexing: true, jobStatus: "running" }) }))).toBe("indexing");
  });

  it("a status call failure (other than no-binary) is error; `unavailable` is just no index", () => {
    expect(deriveRowState(inp({ status: st({ index: null, indexError: "malformed-output" }) }))).toBe("error");
    expect(deriveRowState(inp({ status: st({ index: null, indexError: "unavailable" }) }))).toBe("not-indexed");
  });

  it("loading until both axes have answered; denied and missing win over index states", () => {
    expect(deriveRowState(inp({ binary: null }))).toBe("loading");
    expect(deriveRowState(inp({ status: null }))).toBe("loading");
    expect(deriveRowState(inp({ binary: null, binaryError: "boom" }))).toBe("error");
    expect(deriveRowState(inp({ status: null, statusError: "boom" }))).toBe("error");
    expect(deriveRowState(inp({ denied: true, binary: NONE }))).toBe("denied");
    expect(deriveRowState(inp({ status: st({ folderMissing: true, index: null }) }))).toBe("missing");
  });
});

describe("actionFor — the install action is never a folder action", () => {
  it("maps each state to ONE verb", () => {
    expect(actionFor("not-indexed", null)).toEqual({ kind: "job", job: "init", label: "buildIndex" });
    expect(actionFor("stale", null)).toEqual({ kind: "job", job: "sync", label: "syncNow" });
    expect(actionFor("fresh", null)).toEqual({ kind: "job", job: "index", label: "forceReindex" });
    expect(actionFor("indexing", null).kind).toBe("none");
    expect(actionFor("missing", null).kind).toBe("none");
    expect(actionFor("loading", null).kind).toBe("none");
  });
  it("not-installed routes to Settings — it never starts a job (and there is no install verb here)", () => {
    expect(actionFor("not-installed", null)).toEqual({ kind: "settings" });
  });
  it("Retry rebuilds with `index` when an index exists on disk, else `init`", () => {
    expect(actionFor("error", st())).toMatchObject({ job: "index", label: "retry" });
    expect(actionFor("error", st({ index: null }))).toMatchObject({ job: "init", label: "retry" });
  });
});
