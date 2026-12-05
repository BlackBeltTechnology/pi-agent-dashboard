/**
 * Pure folds of the per-session side-thread (`/btw`) slice kept on `SessionState.btw`.
 *
 * Three inputs write it: the live `btw_state` message (replace), the live `btw_delta`
 * message (append to the in-flight partial when it matches), and the replayed
 * `btw_state` event (`data.state`, thread + staleness only, never a chat row).
 * The slice never touches `messages`.
 *
 * See change: add-btw-side-thread (design D7, D8).
 */
import type { BtwStateSnapshot } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type { SessionState } from "./event-reducer.js";

/** `btw_state` message: the bridge's snapshot is authoritative, replace. */
export function applyBtwSnapshot(state: SessionState, snapshot: BtwStateSnapshot): SessionState {
  return { ...state, btw: snapshot };
}

/**
 * Replayed `btw_state` event: the persisted thread and its staleness replace the
 * slice's; live-only fields (in-flight turn, draft, busy, notice, interrupted)
 * stay as they are, because replay never knows them.
 */
export function applyBtwReplay(state: SessionState, snapshot: BtwStateSnapshot): SessionState {
  const prev = state.btw;
  return {
    ...state,
    btw: {
      thread: snapshot.thread,
      staleness: snapshot.staleness,
      unknownVersion: snapshot.unknownVersion,
      inFlight: prev?.inFlight ?? null,
      draft: prev?.draft ?? null,
      busy: prev?.busy ?? false,
      notice: prev?.notice,
      interrupted: prev?.interrupted,
    },
  };
}

/** `btw_delta` message: append when it belongs to the in-flight turn and is newer than what is folded in. */
export function applyBtwDelta(
  state: SessionState,
  delta: { turnId: string; seq: number; delta: string },
): SessionState {
  const btw = state.btw;
  const inFlight = btw?.inFlight;
  if (!btw || !inFlight) return state;
  if (delta.turnId !== inFlight.turnId || delta.seq <= inFlight.seq) return state;
  return {
    ...state,
    btw: { ...btw, inFlight: { ...inFlight, partial: inFlight.partial + delta.delta, seq: delta.seq } },
  };
}
