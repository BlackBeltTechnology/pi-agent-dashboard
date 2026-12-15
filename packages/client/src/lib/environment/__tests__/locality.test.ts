/**
 * `resolveLocality` evidence order. See change: add-client-environment-detection (test-plan #E9; design D3).
 */
import { describe, expect, it } from "vitest";
import { type HealthRead, normaliseOrigin, resolveLocality } from "../locality.js";

const ok = (sameHost?: boolean): HealthRead => ({ kind: "ok", locality: sameHost === undefined ? undefined : { sameHost } });
const PAGE = "http://localhost:8000";
const REMOTE = "http://192.168.1.99:8000";

describe("resolveLocality evidence order (test-plan #E9)", () => {
  const rows: Array<[string, HealthRead, string, boolean, { serverLocality: string; localityBasis: string }]> = [
    ["server verdict same-host", ok(true), REMOTE, false, { serverLocality: "same-host", localityBasis: "server-peer" }],
    ["server verdict beats the Electron origin", ok(false), "", true, { serverLocality: "other-host", localityBasis: "server-peer" }],
    ["Electron own server without a verdict", ok(), "", true, { serverLocality: "same-host", localityBasis: "electron-owned" }],
    ["old server on a localhost API base", ok(), "", false, { serverLocality: "same-host", localityBasis: "origin" }],
    ["old remote server from a localhost page", ok(), REMOTE, false, { serverLocality: "other-host", localityBasis: "origin" }],
    ["Electron window talking to a remote API base", ok(), REMOTE, true, { serverLocality: "other-host", localityBasis: "origin" }],
  ];
  for (const [name, health, apiBase, electronLocal, expected] of rows) {
    it(name, () => {
      expect(resolveLocality({ health, apiBase, pageOrigin: PAGE, electronLocal })).toEqual(expected);
    });
  }

  it("pending and failed reads are unknown, never a hostname guess", () => {
    for (const health of [{ kind: "pending" }, { kind: "failed" }] as HealthRead[]) {
      expect(resolveLocality({ health, apiBase: "", pageOrigin: PAGE, electronLocal: true })).toEqual({
        serverLocality: "unknown",
        localityBasis: "none",
      });
    }
  });
});

describe("normaliseOrigin", () => {
  it("maps an empty API base to the page origin", () => {
    expect(normaliseOrigin("", PAGE)).toBe(PAGE);
  });
  it("reduces an API base to its origin (trailing slashes, path) without a backtracking regex", () => {
    expect(normaliseOrigin(`${REMOTE}///`, PAGE)).toBe(REMOTE);
    expect(normaliseOrigin(`${REMOTE}/base/`, PAGE)).toBe(REMOTE);
    const many = `${REMOTE}${"/".repeat(50_000)}x`;
    const t = performance.now();
    expect(normaliseOrigin(many, PAGE)).toBe(REMOTE);
    expect(performance.now() - t).toBeLessThan(200);
  });
  it("keeps an unparsable API base unchanged", () => {
    expect(normaliseOrigin("not a url", PAGE)).toBe("not a url");
  });
});

