/**
 * Fixtures shared by `replay-carry.test.ts` (blocking) and `replay-carry.budget.test.ts` (timed copy of P2): event
 * builders and the replay-carry context. See change: migrate-budget-assertions (B-subag-01).
 */
import type { ReplayCarryContext, ReplayCarryEvent } from "@blackbelt-technology/dashboard-plugin-runtime/server";

export type Rec = Record<string, unknown>;
export const ev = (seq: number, eventType: string, data: Rec): ReplayCarryEvent => ({
	seq,
	event: { eventType, timestamp: seq, data },
});
export const entry = (seq: number, agentId: string, index: number, blockId?: number) =>
	ev(seq, "subagent_entry", { agentId, index, entry: { kind: "text" }, ...(blockId === undefined ? {} : { blockId }) });

export function ctxOf(head: ReplayCarryEvent[], gap: ReplayCarryEvent[], tail: ReplayCarryEvent[]): ReplayCarryContext {
	return {
		sessionId: "S",
		gapFromSeq: (head.at(-1)?.seq ?? 0) + 1,
		gapToSeq: (tail[0]?.seq ?? 1) - 1,
		head,
		tail,
		getGapEvents: () => gap,
	};
}
