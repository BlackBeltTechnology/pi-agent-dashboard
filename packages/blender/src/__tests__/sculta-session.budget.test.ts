/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1).
 *
 * X2 (a) wall-clock half: a Sculta call stuck in the child with `timeoutSec: 1` answers `timeout` within 3 s.
 * The functional half (code, child gone, reset routing) stays in `sculta-session.test.ts`.
 *
 * See change: add-sculta-modelling (task 2.32).
 */
import { afterEach, describe, expect, it } from "vitest";
import { resolveLimits } from "../mcp/workspace.js";
import { cleanupAll, makeRoot } from "./helpers/fake-host-kit.js";
import { FakeSupervisor } from "./helpers/fake-supervisor.js";
import { endAllMcp, startMcp } from "./helpers/mcp-stdio.js";
import { scultaKit } from "./helpers/sculta-kit.js";

afterEach(async () => {
  await endAllMcp();
  await cleanupAll();
});

describe("Sculta call timeout budget (X2)", () => {
  it("X2 (a): a stuck sculta_eval with timeoutSec 1 answers timeout within 3 s", async () => {
    const kit = scultaKit({ cfg: { replies: { eval: { never: true } } } });
    const mcp = startMcp(new FakeSupervisor() as never, makeRoot(), resolveLimits({}), { sculta: kit.deps() });
    const t0 = Date.now();
    const r = await mcp.call("sculta_eval", { code: "x", timeoutSec: 1 });
    const ms = Date.now() - t0;
    expect(r.data.code).toBe("timeout");
    expect(ms, `timeout answered after ${ms} ms`).toBeLessThan(3000);
  });
});
