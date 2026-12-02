/**
 * Budget lane (`*.budget.test.*`: excluded from blocking runs by `BUDGET_TEST_EXCLUDE`, collected when the
 * nightly `budget` job sets RUN_BUDGET_TESTS=1; no env gate of its own).
 *
 * Vault redaction masking overhead (P1): p95 <= 5 ms per 64 KiB event with 20 held values (spec
 * credential-delivery: "at most 5 ms at the 95th percentile"). The masking outcomes stay covered by the
 * blocking cases in `vault-redaction.test.ts`.
 *
 * Split from `vault-redaction.test.ts`. See change: migrate-budget-assertions (B-ext-19).
 */
import { describe, expect, it } from "vitest";
import { createMasker } from "../vault-masker.js";
import { entries, hold, setupHeldValues, state } from "./helpers/vault-held-values.js";

setupHeldValues();

describe("masking overhead (P1)", () => {
  it("p95 <= 5 ms per 64 KiB event with 20 held values", () => {
    for (let i = 0; i < 20; i++) hold(`K${i}_KEY`, `v${i}-`.padEnd(8 + ((i * 7) % 57), String.fromCharCode(97 + (i % 26))));
    const m = createMasker(state);
    const rng = (() => { let s = 42; return () => (s = (s * 1664525 + 1013904223) % 4294967296) / 4294967296; })();
    const mkPayload = () => {
      const chars = Array.from({ length: 64 * 1024 }, () => String.fromCharCode(97 + Math.floor(rng() * 26)));
      let text = chars.join("");
      for (let n = 0; n < 3; n++) {
        const v = entries[Math.floor(rng() * entries.length)].value;
        const at = Math.floor(rng() * (text.length - v.length));
        text = text.slice(0, at) + v + text.slice(at + v.length);
      }
      return { content: [{ type: "text", text }] };
    };
    const payloads = Array.from({ length: 1100 }, mkPayload);
    for (let i = 0; i < 100; i++) m.maskDeep(payloads[i], { hold: true });
    const times: number[] = [];
    for (let i = 100; i < 1100; i++) {
      const t0 = performance.now();
      m.maskDeep(payloads[i], { hold: true });
      times.push(performance.now() - t0);
    }
    times.sort((a, b) => a - b);
    const p95 = times[Math.floor(times.length * 0.95)];
    expect(p95).toBeLessThanOrEqual(5);
  });
});
