/**
 * Static scan: App.tsx `clearInMemoryState` (the committed server-switch
 * cleanup) re-baselines the question store and clears pending review arrivals,
 * so server A's rows never ring (or linger) against server B.
 * See change: add-review-rows-to-question-stack (test-plan #F2 structural half).
 */
import * as fs from "node:fs";
import * as path from "node:path";
import * as url from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const src = fs.readFileSync(path.resolve(__dirname, "../App.tsx"), "utf8");

/**
 * @structural-pin server-switch reset contract: clearInMemoryState is an inline closure inside App's server-switch deps; rendering App to drive a switch needs the full WS + router stack
 */
describe("App server switch resets the question stack stores", () => {
  it("calls questionStore.reset() and reviewArrivals.reset() exactly once, inside clearInMemoryState", () => {
    const start = src.indexOf("clearInMemoryState: () => {");
    expect(start).toBeGreaterThan(-1);
    const end = src.indexOf("\n        },", start);
    const body = src.slice(start, end);
    expect(body.match(/questionStore\.reset\(\)/g)).toHaveLength(1);
    expect(body.match(/reviewArrivals\.reset\(\)/g)).toHaveLength(1);
    expect(src.match(/questionStore\.reset\(\)/g)).toHaveLength(1);
    expect(src.match(/reviewArrivals\.reset\(\)/g)).toHaveLength(1);
  });
});
