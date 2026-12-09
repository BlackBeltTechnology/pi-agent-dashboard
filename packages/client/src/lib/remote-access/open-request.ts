/**
 * "Open Remote access" hand-off: every former dialog opener (sidebar chip, connection menu, provisioning
 * goals, the Listen-on-network resume, the Devices notice) navigates to Settings › Security & access ›
 * Remote access and leaves ONE request here — which card to expand, whether to scroll to Devices, and the
 * run to resume. The page takes it once it is mounted (also while it is already open). The opener element
 * is remembered so closing Settings can return focus to the chip that opened it.
 * See change: settings-hotfix (D4, task 9.12).
 */
import type { RunState } from "./steps.js";

export type Way = "wifi" | "mesh" | "public";

export interface OpenRequest {
  /** Card to expand. */
  way?: Way;
  /** `data-testid` to scroll into view once rendered (`pair-a-device` for the Devices section, `legacy-toggle` for "Trust whole networks"). */
  scroll?: string;
  /** A run saved before the Listen-on-network restart: the card resumes at its step. */
  run?: RunState | null;
}

export const REMOTE_ACCESS_PATH = "/settings/remote-access";

let pending: OpenRequest | null = null;
let opener: HTMLElement | null = null;
const listeners = new Set<() => void>();

/** Leave a request for the Remote access page and navigate to it. */
export function openRemoteAccess(navigate: (path: string) => void, req: OpenRequest = {}, trigger?: HTMLElement | null): void {
  pending = req;
  if (trigger !== undefined) opener = trigger;
  for (const l of listeners) l();
  navigate(REMOTE_ACCESS_PATH);
}

/** Read AND clear the pending request. */
export function takeOpenRequest(): OpenRequest | null {
  const r = pending;
  pending = null;
  return r;
}

export function subscribeOpenRequest(l: () => void): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

const isVisible = (el: HTMLElement | null | undefined): el is HTMLElement => !!el && el.isConnected && el.offsetParent !== null;

/** After Settings closes: when Remote access was opened from a chip, focus it when still visible, else a visible connection chip. */
export function restoreOpenerFocus(): void {
  const stored = opener;
  if (!stored) return;
  opener = null;
  const target = isVisible(stored) ? stored : Array.from(document.querySelectorAll<HTMLElement>('[data-testid="connection-chip"]')).find(isVisible);
  target?.focus();
}

/** Test-only reset. */
export function resetOpenRequest(): void {
  pending = null;
  opener = null;
}
