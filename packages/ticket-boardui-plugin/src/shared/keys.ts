/** Ticket keys, by the format's local-key pattern. */
export const TICKET_KEY = /^[A-Z][A-Z0-9]*-[1-9][0-9]{0,14}$/;

/** The format's key order: prefix, then the number. */
export function compareKeys(a: string, b: string): number {
  const [prefixA, numberA] = a.split("-");
  const [prefixB, numberB] = b.split("-");
  if (prefixA !== prefixB) return prefixA < prefixB ? -1 : 1;
  return Number(numberA) - Number(numberB);
}

/** Most keys of one partial read; a larger change is a change of the whole board. */
export const MAX_KEYS = 200;
