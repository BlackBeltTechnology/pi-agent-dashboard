/**
 * Shared fixtures of `preview-origins-warning-churn.test.ts` and its `preview-origins-warning-churn.budget.test.ts`
 * sibling: the config writer (distinct mtime per write), the three config fixtures and the warning filter.
 * Each file owns its `tmp`/`origHome` module state (reassigned in its own `beforeEach`); the writer's `tick`
 * lives in the closure of `makeConfigWriter` and is reset per test.
 *
 * See change: migrate-budget-assertions (B-srv-91/92; design D3, D6 exception).
 */
import fs from "node:fs";
import path from "node:path";

export const HOST = "dash.example.com";
/** Valid wildcard whose suffix shares the dashboard host's registrable parent: tier 2 active ⇒ one warning. */
export const SHARED = { liveServer: { previewOrigins: { wildcard: { suffix: "preview.example.com", forHosts: [HOST] } } } };
/** The same shape on an unrelated registrable domain: tier 2 active, nothing to warn about. */
export const SEPARATE = { liveServer: { previewOrigins: { wildcard: { suffix: "preview.separate-domain.net", forHosts: [HOST] } } } };
/** An invalid suffix: tier 2 is not active, so there is no tossing surface and no warning. */
export const INVALID = { liveServer: { previewOrigins: { wildcard: { suffix: "not a valid suffix!", forHosts: [HOST] } } } };

export const sharedWarnings = (spy: { mock: { calls: unknown[][] } }) =>
  spy.mock.calls.filter((c) => String(c[0]).includes("shares a parent domain"));

/** `write(data)` writes `<tmp>/.pi/dashboard/config.json` and forces a distinct mtime; `reset()` restarts the tick. */
export function makeConfigWriter(getTmp: () => string): { write: (data: object) => void; reset: () => void } {
  let tick = 0;
  const cfg = () => path.join(getTmp(), ".pi", "dashboard", "config.json");
  return {
    write(data) {
      fs.mkdirSync(path.dirname(cfg()), { recursive: true });
      fs.writeFileSync(cfg(), JSON.stringify(data), { mode: 0o600 });
      tick += 2;
      const t = new Date(1_700_000_000_000 + tick * 1000);
      fs.utimesSync(cfg(), t, t);
    },
    reset() {
      tick = 0;
    },
  };
}
