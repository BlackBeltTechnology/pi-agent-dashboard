/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Timed cases of `mock-site-serve.test.ts`, real launcher child: P1 — p95 of 5 cold starts on THIS repo < 10 s
 * (openspec/specs/mockup-site-environment/spec.md); P2 — a start on a fixture returns within 30 s (the own
 * `READY_TIMEOUT_MS`). The blocking copy of the P2 case (LAN text, stop, port freed) stays in `mock-site-serve.test.ts`.
 * See change: add-live-component-mock-site (test-plan P2); add-mock-site-exact-env (P1); migrate-budget-assertions (B-mockup-04, B-mockup-05).
 *
 * @structural-pin reads the tracked generated plugin registry only to put it back after the real launcher regenerates it; asserts nothing on its text
 */

import * as fs from "node:fs";
import * as path from "node:path";
import { describe, expect, it, onTestFinished } from "vitest";
import { children } from "../mock-site-serve.js";
import { makeServableFixture } from "./mock-site-fixture";
import { fakePi, freePort, refused, roots, useServeCleanup } from "./mock-site-serve-harness";

useServeCleanup();

describe("serve_mock_site (budgets)", () => {
  it("starts on THIS repo within the budget: p95 of 5 cold starts < 10 s (P1)", async () => {
    const { tools } = fakePi();
    const t = tools.get("serve_mock_site")!;
    const repo = path.resolve(__dirname, "../../../..");
    // The inherited client config regenerates this tracked file on start (as `npm run dev` does): put it back.
    const generated = path.join(repo, "packages/client/src/generated/plugin-registry.tsx");
    const before = fs.existsSync(generated) ? fs.readFileSync(generated, "utf8") : null;
    onTestFinished(() => { if (before !== null && fs.readFileSync(generated, "utf8") !== before) fs.writeFileSync(generated, before); });
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const port = await freePort();
      const t0 = Date.now();
      const r = await t.execute("t", { dir: repo, port });
      expect(r.details.local, r.content[0].text).toBe(`http://localhost:${port}`);
      times.push(Date.now() - t0);
      await t.execute("t", { stop: true, port });
    }
    times.sort((a, b) => a - b);
    expect(times[Math.ceil(0.95 * times.length) - 1]).toBeLessThan(10_000);
  }, 120_000);

  it("starts within 30s, LAN text only with lan, stops and frees the port (E19, P2, X3)", async () => {
    const { tools, handlers } = fakePi();
    const t = tools.get("serve_mock_site")!;
    const root = makeServableFixture(); roots.push(root);
    const port = await freePort();
    const t0 = Date.now();
    const a = await t.execute("t", { dir: root, port });
    expect(Date.now() - t0).toBeLessThan(30_000);
    expect(a.content[0].text).toContain(`http://localhost:${port}`);
    expect(a.content[0].text).not.toMatch(/LAN:/);
    await t.execute("t", { stop: true, port });
    expect(await refused(port)).toBe(true);
    const b = await t.execute("t", { dir: root, port, lan: true });
    expect(b.content[0].text).toMatch(/LAN:/);
    expect(b.content[0].text).toMatch(/view-only/);
    expect(b.content[0].text).toMatch(/readable on the LAN/);
    const child = children.get(port)!;
    await handlers.get("session_shutdown")!();
    expect(child.exitCode !== null || child.signalCode !== null).toBe(true);
    expect(await refused(port)).toBe(true);
  }, 90_000);
});
