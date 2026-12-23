/** The done window of the default board (design D4): 14 days of UTC dates, the first one included. */
const DONE_DAYS = 14;

/** Oldest `resolved` date shown. Dates are `YYYY-MM-DD`, so they compare as text; an empty one is older than all. */
export const doneSince = (now: number): string => new Date(now - DONE_DAYS * 86_400_000).toISOString().slice(0, 10);

/** Is a ticket of this current status shown without "Show closed"? `done`: the `done`-category states in order. */
export const inDefaultWindow = (status: string, resolved: string, done: readonly string[], since: string): boolean =>
  !done.includes(status) || (status === done[0] && resolved >= since);
