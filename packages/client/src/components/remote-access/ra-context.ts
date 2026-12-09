/**
 * Context handed to every step body — one object so a step never fetches its
 * own copy of state the card already holds.
 *
 * See change: add-remote-access-wizard; settings-hotfix (task 9.10: steps render inline in the way-in cards).
 */

import type { RunState, Snapshot, StepId } from "../../lib/remote-access/steps.js";
import type { RemoteAccessSnapshot } from "../../lib/remote-access/use-remote-access-snapshot.js";

export interface StepCtx {
  snap: Snapshot;
  ra: RemoteAccessSnapshot;
  run: RunState;
  /** Re-read every source (after a write). */
  refresh: () => Promise<void>;
  patchRun: (p: Partial<RunState>) => void;
  /** Mark a step done for this run. */
  complete: (id: StepId) => void;
  /** Jump within the Remote access page: the provider readiness board under Advanced, or the trusted networks in "On my Wi-Fi". */
  goto: (target: "advanced" | "wifi-trust") => void;
  /** The card's error region (`remote-access-card-<way>-error`). */
  setError: (message: string | null) => void;
}
