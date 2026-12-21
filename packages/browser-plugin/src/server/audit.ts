/**
 * Per-relay audit ring (change: add-browser-relay, task 2.6 / spec
 * `browser-relay` "Audit trail").
 *
 * Holds the last `capacity` entries in memory for the process lifetime — the
 * audit is a live diagnostic surface (`GET /api/browser/audit`), not durable
 * history. Two invariants the spec pins:
 *
 *  1. `detail` carries URLs and METHOD NAMES only. Never a request/response
 *     payload, never the relay guid, never a profile token. That is enforced
 *     by typing `detail` as a string and by `instanceId` being a separate,
 *     non-secret public id (the guid is never handed to the ring at all).
 *  2. `auditSeq` is strictly monotonic across appends (it is a counter, NOT
 *     `entries.length`), because the client uses "did auditSeq change?" as its
 *     refetch signal — a seq that wrapped or repeated on ring rollover would
 *     silently stop the audit viewer updating.
 */

import { redactExtensionUrl } from "./redact.js";

/**
 * Strip `?query` and `#fragment` from a URL-shaped detail (`scheme://…` or
 * `about:`), so OAuth `code=` / `state=` / `authuser=` never reach the
 * viewer-served ring. Non-URL details (method names, `closed:<reason>`,
 * `tab:7 reason:…`, `mouse`) pass through untouched.
 * See change: add-dedicated-agent-browser (D9).
 */
export function stripUrlQueryAndFragment(detail: string): string {
  if (!/^(?:[a-z][a-z0-9+.-]*:\/\/|about:)/i.test(detail)) return detail;
  const cut = detail.search(/[?#]/);
  return cut === -1 ? detail : detail.slice(0, cut);
}

/** Kinds the spec enumerates. A caller may not invent its own. */
type AuditKind =
  | "attach"
  | "detach"
  | "navigate"
  | "createTarget"
  | "denied"
  | "viewer-subscribe"
  | "viewer-subscribe-refused"
  | "viewer-input"
  // `open`: an agent-initiated pane open (accepted or refused). `dropped`: a
  // CDP verb acknowledged and discarded (Browser.setDownloadBehavior).
  // See change: add-browser-editor-pane-tab.
  | "open"
  | "dropped"
  // Pane toolbar actions on an instance (detail `tab:<n> host:<hostId>`).
  // See change: add-electron-local-agent-browser (task 3.2).
  | "pop-out"
  | "dock"
  | "open-external";

/** Pane toolbar actions accepted by `POST /api/browser/pane-action`. */
export const PANE_AUDIT_ACTIONS = ["pop-out", "dock", "open-external"] as const;
export type PaneAuditAction = (typeof PANE_AUDIT_ACTIONS)[number];

export interface AuditEntry {
  /** Epoch ms. */
  ts: number;
  /** Stable Chrome profile key (never the user-editable label). */
  profileDirectory: string;
  /** Public, non-secret instance address (never the guid). */
  instanceId: string;
  kind: AuditKind;
  /** URL / CDP method name / input kind — a plain string, never a payload. */
  detail: string;
}

export interface AuditAppend {
  profileDirectory: string;
  instanceId: string;
  kind: AuditKind;
  detail: string;
}

export const AUDIT_CAPACITY = 500;

export class AuditRing {
  private readonly capacity: number;
  private readonly now: () => number;
  private entries: AuditEntry[] = [];
  private seq = 0;
  private onAppend?: (entry: AuditEntry) => void;

  constructor(
    capacity: number = AUDIT_CAPACITY,
    now: () => number = () => Date.now(),
  ) {
    this.capacity = capacity;
    this.now = now;
  }

  /**
   * Observe every append (the status broadcaster coalesces its refresh off
   * this). One listener; `undefined` clears it. An observer must never break
   * an append, so its throw is swallowed.
   */
  setOnAppend(listener: ((entry: AuditEntry) => void) | undefined): void {
    this.onAppend = listener;
  }

  /** Monotonic append counter — the client's audit-refresh signal. */
  get auditSeq(): number {
    return this.seq;
  }

  get size(): number {
    return this.entries.length;
  }

  /**
   * Append one entry and return it. Drops the OLDEST entry once the ring is
   * full, so the newest `capacity` entries are always the ones served.
   */
  append(input: AuditAppend): AuditEntry {
    const entry: AuditEntry = {
      ts: this.now(),
      profileDirectory: input.profileDirectory,
      instanceId: input.instanceId,
      kind: input.kind,
      // Coerce: a caller passing a non-string (a payload object, most likely)
      // must never leak it into the audit — a URL/method is all that is allowed.
      // Redact on the way in: a `chrome-extension:` URL (the connect page) must
      // never keep its token/guid query in a viewer-served ring. Every other URL
      // loses its query + fragment too (OAuth codes), for every profile.
      detail: stripUrlQueryAndFragment(
        redactExtensionUrl(typeof input.detail === "string" ? input.detail : String(input.detail)),
      ),
    };
    this.entries.push(entry);
    this.seq += 1;
    if (this.entries.length > this.capacity) {
      this.entries.splice(0, this.entries.length - this.capacity);
    }
    try {
      this.onAppend?.(entry);
    } catch {
      /* an observer must not break an append */
    }
    return entry;
  }

  /**
   * Entries NEWEST-FIRST (spec "Audit read"). `profileDirectory` narrows to
   * one profile; omitted → every profile.
   */
  list(profileDirectory?: string): AuditEntry[] {
    const wanted =
      profileDirectory === undefined
        ? this.entries
        : this.entries.filter((e) => e.profileDirectory === profileDirectory);
    return [...wanted].reverse();
  }

  /** Drop every entry (tests / kill-switch reset). Leaves `auditSeq` monotonic. */
  clear(): void {
    this.entries = [];
  }
}
