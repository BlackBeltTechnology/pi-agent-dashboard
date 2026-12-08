/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Icon-slot render overhead (change: rich-chat-links, test-plan #P4): 5 000 file tokens rendered through
 * `LinkifiedText` inside a `LinkResolutionProvider` (icon slot + state subscription per link) vs the same text on a
 * surface with no provider (the pre-change DOM). Pattern: lib/__tests__/linkify-tool-output.budget.test.ts.
 * The 5 000-button outcome is also asserted without timing in the blocking `LinkifiedText.test.tsx`.
 *
 * Renamed from `LinkifiedText.perf.test.tsx`. See change: migrate-budget-assertions (B-client-02).
 */
import { cleanup, render } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { LinkResolutionStore } from "../../../lib/chat/link-resolution-store.js";
import { LinkResolutionProvider } from "../../chat/LinkResolutionProvider.js";
import { LinkifiedText } from "../LinkifiedText.js";
import { makeToolContext } from "../make-tool-context.js";

class NeverVisibleIO {
  observe() {}
  unobserve() {}
  disconnect() {}
  takeRecords() {
    return [];
  }
}

const TOKENS = 5000;
const text = Array.from({ length: TOKENS }, (_, i) => `packages/client/src/mod${i % 50}/file${i}.ts:${i + 1}: error here`).join("\n");
const context = makeToolContext({ cwd: "/repo", sessionId: "S" });

function timeRender(withProvider: boolean): number {
  const ui = <LinkifiedText text={text} context={context} />;
  const start = performance.now();
  const r = render(withProvider ? <LinkResolutionProvider store={new LinkResolutionStore()} sessionId="S">{ui}</LinkResolutionProvider> : ui);
  const elapsed = performance.now() - start;
  expect(r.container.querySelectorAll("button")).toHaveLength(TOKENS);
  r.unmount();
  return elapsed;
}

beforeAll(() => {
  vi.stubGlobal("IntersectionObserver", NeverVisibleIO);
});
afterEach(cleanup);

describe("LinkifiedText — icon overhead (P4)", () => {
  it("renders 5 000 file links with icon slots within the overhead budget", { timeout: 120_000 }, () => {
    timeRender(false); // warm-up: JIT + first-render caches
    const base: number[] = [];
    const rich: number[] = [];
    for (let i = 0; i < 5; i++) {
      base.push(timeRender(false)); // alternate so drift / GC hits both sides alike
      rich.push(timeRender(true));
    }
    const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
    // Design target: ≤ 10 % over the pre-change render. Measured here: 1.12–1.17x — jsdom pays full DOM-construction
    // cost for the extra <svg><path/> per link (a browser does not), and ±10 % run-to-run noise rules out a literal
    // 1.10 gate. GitHub runners measure 1.42–1.51x on every run (nightly, ci.yml, v0.12.0 release gate x2), so the
    // ceiling is 1.75: it still fails on a real regression (a per-link fetch/observer/re-render doubles it).
    expect(median(rich) / median(base)).toBeLessThanOrEqual(1.75);
  });
});
