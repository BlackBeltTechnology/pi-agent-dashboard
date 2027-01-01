/**
 * The command-line sign-in of each session, as the server last described it.
 * `useMessageHandler` writes it, the card in chat reads it. It holds the step to
 * show and how it ended; what the user types never gets here.
 * See change: add-mid-turn-tool-oauth.
 */
import type { CliSignInSettledBrowserMessage, CliSignInStepBrowserMessage } from "@blackbelt-technology/pi-dashboard-shared/browser-protocol.js";
import type { CliSignInEnding, CliSignInStep, CliSignInSubject } from "@blackbelt-technology/pi-dashboard-shared/cli-sign-in.js";
import { useCallback, useSyncExternalStore } from "react";

export interface CliSignInView {
  requestId: string;
  subject: CliSignInSubject;
  step?: CliSignInStep;
  /** Epoch ms on this computer's clock. */
  endsAt?: number;
  /** The step was answered before this browser connected. */
  answered?: boolean;
  ending?: CliSignInEnding;
  account?: string;
}

const views = new Map<string, CliSignInView>();
const listeners = new Set<() => void>();
const changed = (): void => {
  for (const l of listeners) l();
};

/** A new sign-in was asked for: what the last one showed is over. */
export function clearCliSignIn(sessionId: string): void {
  if (views.delete(sessionId)) changed();
}

export function setCliSignInStep({ sessionId, requestId, subject, step, answered }: CliSignInStepBrowserMessage): void {
  views.set(sessionId, { requestId, subject, step, endsAt: Date.now() + step.remainingMs, ...(answered ? { answered } : {}) });
  changed();
}

export function settleCliSignIn({ sessionId, requestId, subject, ending, account }: CliSignInSettledBrowserMessage): void {
  try {
    sessionStorage.removeItem(openedKey(requestId));
  } catch {
    /* nothing was remembered */
  }
  views.set(sessionId, { requestId, subject, ending, ...(account ? { account } : {}) });
  changed();
}

export function useCliSignIn(sessionId: string | undefined): CliSignInView | undefined {
  const subscribe = useCallback((l: () => void) => {
    listeners.add(l);
    return () => void listeners.delete(l);
  }, []);
  const read = (): CliSignInView | undefined => (sessionId ? views.get(sessionId) : undefined);
  return useSyncExternalStore(subscribe, read, read);
}

const openedKey = (requestId: string): string => `pi-dashboard:cli-sign-in-opened:${requestId}`;

/**
 * The link whose page the user opened in this sign-in; some tools use the same link every time. Kept for the tab: a phone often reloads the
 * dashboard after the switch to the provider's page, and the user then needs the field.
 */
export function wasOpened(requestId: string, link: string): boolean {
  try {
    return sessionStorage.getItem(openedKey(requestId)) === link;
  } catch {
    return false;
  }
}
export function rememberOpened(requestId: string, link: string): void {
  try {
    sessionStorage.setItem(openedKey(requestId), link);
  } catch {
    /* only a reload forgets it */
  }
}

/** Test-only reset. */
export function __resetCliSignIn(): void {
  views.clear();
  listeners.clear();
}
