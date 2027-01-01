/**
 * `useBtwSurface` — the client-side wiring of the side thread (`/btw`) for ONE bound session,
 * shared by the Side thread dock lane and the main composer (siblings under App).
 *
 * Owns the state those two surfaces share and nothing else: whether an EMPTY lane is held open
 * (bare `/btw`, Re-sync, `Alt+/`), the one-shot request to focus the side-thread composer, and a ref
 * to the main composer's textarea (so the lane can hand focus back). It turns lane / composer
 * intents into typed `btw_command` messages (never `send_prompt`) and drives the dock accordion
 * (`/btw` closes any other open lane, opens Side thread).
 *
 * Returns `{ lane, composer }` — both `undefined` when the session does not report the
 * side-thread capability (the surface is then hidden and `/btw` refused in the composer).
 *
 * See change: add-btw-side-thread (design D2, D7).
 */

import type { BtwCommandBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { BtwStateSnapshot } from "@blackbelt-technology/pi-dashboard-shared/btw.js";
import type { BtwCommandFields } from "@blackbelt-technology/pi-dashboard-shared/protocol.js";
import { type MutableRefObject, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ToolContext } from "../tool-renderers/types.js";
import type { DockLaneKey } from "./composer-dock-model.js";

/** What the Side thread lane needs (see `useBtwLane`). */
export interface BtwLaneInput {
  sessionId: string;
  state: BtwStateSnapshot | undefined;
  /** The session's tool context: file links in answers open like in the main chat. */
  toolContext?: ToolContext;
  /** An EMPTY lane the user keeps open (bare `/btw`, Re-sync). */
  heldOpen: boolean;
  /** Keep the lane open even when the thread is empty (Re-sync). */
  onHold: () => void;
  /** The lane was cleared by the user: no empty lane stays behind. */
  onRelease: () => void;
  onCommand: (fields: BtwCommandFields) => void;
  /** Focus the side-thread composer once (`Alt+/`, bare `/btw`). */
  sideFocusRequested: boolean;
  onSideFocusHandled: () => void;
  /** `Alt+/` inside the side-thread composer. */
  onFocusMain: () => void;
  /** Escape inside the lane. */
  onCloseLane: () => void;
}

/** What the main composer needs to intercept `/btw…`. */
export interface BtwComposerProps {
  /** The session reports the side-thread capability. */
  available: boolean;
  onCommand: (fields: BtwCommandFields) => void;
  /** Open the Side thread lane (held open when empty); `focusSide` moves focus into its composer. */
  onOpen: (opts?: { focusSide?: boolean }) => void;
  /** `/btw:clear`: the lane should not stay behind as an empty one. */
  onRelease: () => void;
  /** The composer registers its textarea here so the lane can return focus to it. */
  mainInputRef: MutableRefObject<HTMLTextAreaElement | null>;
}

export interface UseBtwSurfaceInput {
  /** Bound session id; `null`/`undefined` → no surface. */
  sessionId: string | null | undefined;
  /** `session.capabilities?.btw === 1`. */
  capable: boolean;
  /** `SessionState.btw` of the bound session. */
  state: BtwStateSnapshot | undefined;
  /** The bound session's tool context (file links). */
  toolContext?: ToolContext;
  /** Send a browser → server message (App's `send`). */
  send: (msg: BtwCommandBrowserMessage) => void;
  /** The dock accordion (`useDockAccordion`). */
  openLane: DockLaneKey | null;
  setOpenLane: (next: DockLaneKey | null) => void;
}

interface Held {
  bindKey: string | null | undefined;
  heldOpen: boolean;
  focusSide: boolean;
}

export function useBtwSurface({
  sessionId,
  capable,
  state,
  toolContext,
  send,
  openLane,
  setOpenLane,
}: UseBtwSurfaceInput): { lane: BtwLaneInput | undefined; composer: BtwComposerProps | undefined } {
  // Reset on every bind (derived during render, like `useDockAccordion`): a session never inherits
  // another session's held-open lane or pending focus request.
  const [held, setHeld] = useState<Held>({ bindKey: sessionId, heldOpen: false, focusSide: false });
  if (held.bindKey !== sessionId) setHeld({ bindKey: sessionId, heldOpen: false, focusSide: false });
  const mainInputRef = useRef<HTMLTextAreaElement | null>(null);

  const heldOpen = held.bindKey === sessionId && held.heldOpen;
  const sideFocusRequested = held.bindKey === sessionId && held.focusSide;

  // An empty lane hides when the user collapses it: release the hold whenever the lane is not open.
  // (A lane with a thread stays by itself; releasing then is harmless.)
  useEffect(() => {
    if (heldOpen && openLane !== "btw") setHeld((prev) => ({ ...prev, heldOpen: false }));
  }, [heldOpen, openLane]);

  const onCommand = useCallback(
    (fields: BtwCommandFields) => {
      if (sessionId) send({ type: "btw_command", sessionId, ...fields });
    },
    [send, sessionId],
  );
  const onHold = useCallback(() => setHeld((prev) => ({ ...prev, heldOpen: true })), []);
  const onRelease = useCallback(() => setHeld((prev) => ({ ...prev, heldOpen: false })), []);
  const onOpen = useCallback(
    (opts?: { focusSide?: boolean }) => {
      setHeld((prev) => ({ ...prev, heldOpen: true, focusSide: opts?.focusSide ? true : prev.focusSide }));
      setOpenLane("btw");
    },
    [setOpenLane],
  );
  const onSideFocusHandled = useCallback(() => setHeld((prev) => ({ ...prev, focusSide: false })), []);
  const onFocusMain = useCallback(() => mainInputRef.current?.focus(), []);
  const onCloseLane = useCallback(() => setOpenLane(null), [setOpenLane]);

  const lane = useMemo<BtwLaneInput | undefined>(
    () =>
      sessionId && capable
        ? { sessionId, state, toolContext, heldOpen, onHold, onRelease, onCommand, sideFocusRequested, onSideFocusHandled, onFocusMain, onCloseLane }
        : undefined,
    [sessionId, capable, state, toolContext, heldOpen, onHold, onRelease, onCommand, sideFocusRequested, onSideFocusHandled, onFocusMain, onCloseLane],
  );
  const composer = useMemo<BtwComposerProps | undefined>(
    () => (sessionId ? { available: capable, onCommand, onOpen, onRelease, mainInputRef } : undefined),
    [sessionId, capable, onCommand, onOpen, onRelease],
  );
  return { lane, composer };
}
