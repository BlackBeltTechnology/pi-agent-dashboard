/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Timed copy of P2 of `replay-carry.test.ts`: 30 open agents and 3000 gap entries are carried in < 200 ms. The
 * carried length and the 2 MiB byte bound stay in the blocking copy. See change: migrate-budget-assertions (B-subag-01).
 */
import type { ReplayCarryEvent } from "@blackbelt-technology/dashboard-plugin-runtime/server";
import { describe, expect, it } from "vitest";
import { createSubagentsReplayCarry } from "../replay-carry.js";
import { ctxOf, entry, ev } from "./helpers/replay-carry-fixtures.js";

describe("subagents replay carry (budgets)", () => {
	it("P2: 30 open agents, 3000 gap entries stay fast and carry within the 2 MiB bound", async () => {
		const handler = createSubagentsReplayCarry();
		const gap: ReplayCarryEvent[] = [];
		let seq = 1000;
		for (let a = 0; a < 30; a++) gap.push(ev(seq++, "subagent_created", { id: `a${a}`, type: "t", description: "d" }));
		for (let i = 0; i < 3000; i++) gap.push(entry(seq++, `a${i % 30}`, Math.floor(i / 30)));
		const t0 = performance.now();
		const out = (await handler(ctxOf([], gap, []))) as ReplayCarryEvent[];
		expect(performance.now() - t0).toBeLessThan(200);
		expect(out.length).toBe(3030);
		expect(Buffer.byteLength(JSON.stringify(out.slice(0, 2000)))).toBeLessThan(2 * 1024 * 1024);
	});
});
