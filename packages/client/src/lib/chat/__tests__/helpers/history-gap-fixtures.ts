/**
 * Fixtures shared by the blocking `history-gap-trigger.test.ts` and the nightly
 * `history-gap-trigger.budget.test.ts`.
 *
 * See change: migrate-budget-assertions (B-client-09).
 */
import type { TriggerInputs } from "../../history-gap.js";

/** A state that fires: head-free, in-band, intent expressed, motion settled. */
export const firing = (over: Partial<TriggerInputs> = {}): TriggerInputs => ({
  headFree: true,
  nearTop: true,
  pendingUserIntent: true,
  suppressed: false,
  armed: true,
  pending: false,
  failed: false,
  atFloor: false,
  ...over,
});
