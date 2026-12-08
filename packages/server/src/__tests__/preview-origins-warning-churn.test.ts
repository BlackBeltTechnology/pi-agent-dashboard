/**
 * Tier-2 cookie-tossing warning under config churn.
 *
 *  T.P20  200 config writes in 10 s alternating an invalid / valid shared-parent wildcard suffix: no more than one
 *         warning per effective change (dedupe on identical state); evaluation time per write ≤ 1.2× the same
 *         churn with no warning to emit, measured in the same run (Q48).
 *
 * The warning lives in `config-snapshot.ts` (`warnParentDomainShare`, called from the change-only logging block of
 * `getResolvedPreviewOrigins`), so this sits in the server package beside `config-snapshot-preview-origins.test.ts`.
 *
 * See change: serve-live-previews-on-capability-origin (D10; task 4.3; test-plan #P20, Q21, Q48); the 10 s window and the 1.2× evaluation-time bound are in `preview-origins-warning-churn.budget.test.ts`.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  getResolvedPreviewOrigins,
  resetConfigSnapshot,
  setPreviewOriginsRuntime,
} from "../config-snapshot.js";
import { HOST, INVALID, makeConfigWriter, SEPARATE, SHARED, sharedWarnings } from "./helpers/preview-origins-churn-kit.js";

let tmp: string;
let origHome: string | undefined;
const writer = makeConfigWriter(() => tmp);
const write = writer.write;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "po-churn-"));
  origHome = process.env.HOME;
  process.env.HOME = tmp;
  writer.reset();
  resetConfigSnapshot();
  setPreviewOriginsRuntime({});
});
afterEach(() => {
  process.env.HOME = origHome;
  vi.restoreAllMocks();
  setPreviewOriginsRuntime({});
  resetConfigSnapshot();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("T.P20 — warning storm on config churn", () => {
  it("sanity: the three fixtures resolve as intended (shared ⇒ tier 2 + warning, separate ⇒ tier 2 only, invalid ⇒ no tier 2)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    write(SHARED);
    expect(getResolvedPreviewOrigins().tiers).toContain(2);
    expect(sharedWarnings(warn)).toHaveLength(1);
    write(SEPARATE);
    expect(getResolvedPreviewOrigins().tiers).toContain(2);
    expect(sharedWarnings(warn)).toHaveLength(1); // no new one
    write(INVALID);
    expect(getResolvedPreviewOrigins().tiers).not.toContain(2);
    expect(sharedWarnings(warn)).toHaveLength(1);
  });

  it("200 alternating invalid/valid shared-parent writes: exactly one warning per effective change into the shared state, none otherwise", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    let effectiveChanges = 0; // writes that moved the resolved state INTO "tier 2 + shared parent"
    for (let i = 0; i < 200; i++) {
      const shared = i % 2 === 1; // 0: invalid, 1: shared, 2: invalid, …
      write(shared ? SHARED : INVALID);
      const before = sharedWarnings(warn).length;
      getResolvedPreviewOrigins();
      const emitted = sharedWarnings(warn).length - before;
      if (shared) {
        effectiveChanges++;
        expect(emitted, `write ${i}`).toBe(1);
      } else expect(emitted, `write ${i}`).toBe(0);
    }
    expect(effectiveChanges).toBe(100);
    expect(sharedWarnings(warn)).toHaveLength(100); // ≤ 1 per effective change, never a storm
    // every line names the dashboard host once (one forHosts entry ⇒ one line per change)
    expect(sharedWarnings(warn).every((c) => String(c[0]).includes(HOST))).toBe(true);
  });

  it("dedupe on identical state: 200 rewrites of the same effective config (the stamp moves every time) add no warning after the first", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    for (let i = 0; i < 200; i++) {
      // an unrelated key changes, so the file really is rewritten and re-parsed; the resolved preview state is identical
      write({ ...SHARED, ui: { churn: i } });
      getResolvedPreviewOrigins();
    }
    expect(sharedWarnings(warn)).toHaveLength(1);
    // repeated reads of an unchanged file never warn either
    for (let i = 0; i < 1000; i++) getResolvedPreviewOrigins();
    expect(sharedWarnings(warn)).toHaveLength(1);
  });

  it("a read burst between two writes is one evaluation: still one warning per change", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    for (let round = 0; round < 20; round++) {
      write(round % 2 === 0 ? SHARED : INVALID);
      for (let k = 0; k < 50; k++) getResolvedPreviewOrigins();
    }
    expect(sharedWarnings(warn)).toHaveLength(10);
  });

});
