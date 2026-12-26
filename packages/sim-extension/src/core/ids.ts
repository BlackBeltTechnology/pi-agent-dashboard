/**
 * Record ids (design D2): lowercase ULIDs `a-` attempts, `e-` events, `d-`
 * drafts; problems `p-<12 hex>` derived from the normalised name, so the same
 * name yields the same problem on every machine and branch.
 */
import { createHash, randomBytes } from "node:crypto";

const CROCKFORD = "0123456789abcdefghjkmnpqrstvwxyz";

/** Route / CLI id grammar; anything else is refused before touching disk. */
export const ID_RE = /^[pade]-[0-9a-z]{8,32}$/;

let lastTime = -1;
let lastRandom: number[] = [];

/** Monotonic lowercase ULID (26 chars). */
export function ulid(now = Date.now()): string {
  let time = "";
  let t = now;
  for (let i = 0; i < 10; i++) {
    time = CROCKFORD[t % 32] + time;
    t = Math.floor(t / 32);
  }
  if (now === lastTime) {
    // Same millisecond: increment the random part so ids stay sortable.
    let i = lastRandom.length - 1;
    while (i >= 0 && lastRandom[i] === 31) lastRandom[i--] = 0;
    if (i >= 0) lastRandom[i]++;
  } else {
    lastTime = now;
    lastRandom = [...randomBytes(16)].map((b) => b % 32);
  }
  return time + lastRandom.map((n) => CROCKFORD[n]).join("");
}

export const newAttemptId = (): string => `a-${ulid()}`;
export const newEventId = (now?: number): string => `e-${ulid(now)}`;

/** An event id greater than `floor`, also when `floor` came from a machine whose clock runs ahead. */
export function newEventIdAfter(floor: string): string {
  const id = newEventId();
  if (id > floor) return id;
  const time = [...floor.slice(2, 12)].reduce((t, c) => t * 32 + Math.max(0, CROCKFORD.indexOf(c)), 0);
  const later = newEventId(time + 1);
  if (later <= floor) throw new Error("the latest decision has an id that cannot be followed");
  return later;
}
export const newDraftId = (): string => `d-${ulid()}`;

/** NFC, lowercase, trim, collapse internal whitespace runs to one space. */
export function normalizeProblemName(name: string): string {
  return name.normalize("NFC").toLowerCase().trim().replace(/\s+/g, " ");
}

export function problemIdOf(name: string): string {
  return `p-${createHash("sha1").update(normalizeProblemName(name)).digest("hex").slice(0, 12)}`;
}

export const PROBLEM_ID_RE = /^p-[0-9a-f]{12}$/;

export function sha1(text: string): string {
  return createHash("sha1").update(text).digest("hex");
}
