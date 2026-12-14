/**
 * Pure state derivation for the folder surfaces, ordered over BOTH axes (ui-plan "Row state derivation"):
 * the HOST-global binary axis outranks the folder's own index axis — the capability is absent for every
 * folder whatever `.codegraph/` holds on disk. No React, no fetch.
 *
 * Row order: denied > not-installed > loading > missing > indexing > busy > (rebuild in progress → indexing) > owned
 * > error > not-indexed > stale > fresh. A running job or a busy folder hides a stale error; `busy` (a live SHORT-lived
 * writer elsewhere) outranks `rebuildInProgress`; the "set up" hint is separate and last (`showSetupHint`).
 *
 * See change: add-codegraph-code-plane (task 5.4); codegraph-project-config-wizard (tasks 3.1, 3.5).
 */
import type { CodegraphBinaryState, CodegraphJobKind, CodegraphStatus } from "../shared/codegraph-plugin-types.js";

export type RowState = "loading" | "denied" | "not-installed" | "missing" | "error" | "indexing" | "busy" | "owned" | "not-indexed" | "stale" | "fresh";

export interface RowInputs {
  /** `null` until the host probe settles. */
  binary: CodegraphBinaryState | null;
  /** The host probe itself failed (transport) — distinct from `available:false`. */
  binaryError: string | null;
  status: CodegraphStatus | null;
  denied: boolean;
  /** A poll outage surfaced by the store (after MAX_POLL_MISSES). */
  statusError: string | null;
}

/** The folder axis, once the host axis answered `available`. */
function folderState(s: CodegraphStatus): RowState {
  if (s.folderMissing) return "missing";
  if (s.indexing) return "indexing";
  // A live lock held by another process: waiting is not a failure, so busy/owned hide a stale error. `busy` (a short-lived
  // writer, waited on) outranks the index's own `rebuildInProgress`, which that very writer causes.
  if (s.lockHolder?.kind === "short-lived") return "busy";
  if (s.index?.rebuildInProgress) return "indexing";
  if (s.lockHolder?.kind === "long-lived") return "owned";
  // A job that ended `busy` (bound expired) was a wait, not a failure; with the holder gone the index state is the truth.
  const jobFailed = s.jobStatus === "error" && s.lastError !== "busy";
  if (jobFailed || s.lastFailure || (s.indexError && s.indexError !== "unavailable")) return "error";
  // An interrupted build leaves `.codegraph/` behind: initialized but not ready is NOT an index (design D5).
  if (!s.index?.initialized || !s.index.ready) return "not-indexed";
  return s.index.pendingTotal > 0 ? "stale" : "fresh";
}

export function deriveRowState(i: RowInputs): RowState {
  if (i.denied) return "denied";
  if (i.binary && !i.binary.available) return "not-installed";
  if (!i.binary) return i.binaryError ? "error" : "loading";
  if (!i.status) return i.statusError ? "error" : "loading";
  return folderState(i.status);
}

/** The "set up" hint (a control NEXT TO the pill, never inside it): an unconfigured project on any folder-axis state. Last in precedence. */
export function showSetupHint(state: RowState, status: CodegraphStatus | null): boolean {
  if (status?.hasConfig !== false) return false;
  return state !== "denied" && state !== "not-installed" && state !== "loading" && state !== "missing";
}

/** The ONE folder action for a state: a job to start, "settings" (host fix lives on the global surface), or none. */
export type FolderAction = { kind: "job"; job: CodegraphJobKind; label: "buildIndex" | "syncNow" | "forceReindex" | "retry" } | { kind: "settings" } | { kind: "none"; label: "indexing" | "folderMissing" | "loading" };

export function actionFor(state: RowState, status: CodegraphStatus | null): FolderAction {
  switch (state) {
    case "not-installed":
      return { kind: "settings" };
    case "not-indexed":
      return { kind: "job", job: "init", label: "buildIndex" };
    case "stale":
      return { kind: "job", job: "sync", label: "syncNow" };
    case "fresh":
      return { kind: "job", job: "index", label: "forceReindex" };
    case "busy":
    case "owned":
    case "error":
      // Re-init refuses on an existing index (the driver rebuilds via `index`), so Retry picks by what is on disk.
      return { kind: "job", job: status?.index?.initialized ? "index" : "init", label: "retry" };
    case "indexing":
      return { kind: "none", label: "indexing" };
    case "missing":
      return { kind: "none", label: "folderMissing" };
    default:
      return { kind: "none", label: "loading" };
  }
}
