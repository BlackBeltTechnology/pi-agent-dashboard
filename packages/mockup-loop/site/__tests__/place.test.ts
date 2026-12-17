/**
 * L1 — the reviewer's place across a reload (pure decisions): record validity, the retry marker, the shown mock, and
 * the default-mock pin. See change: fix-mock-site-stability (design D4, test-plan #E6-#E10).
 */
import { describe, expect, it } from "vitest";
import { normalizeHref, parsePlace, pinHash, PLACE_TTL_MS, restoreY } from "../place.ts";

const now = 1_800_000_000_000;
const rec = (at: number, mock = "A", href = "/#A") => ({ href, mock, y: 2400, at });

describe("reload place", () => {
  it("E6 a record 9m59s old for the same href and shown mock restores its y", () => {
    expect(restoreY(rec(now - (9 * 60 + 59) * 1000), "/#A", "A", now)).toBe(2400);
  });

  it("E7 a record 10m01s old is expired", () => {
    expect(restoreY(rec(now - (10 * 60 + 1) * 1000), "/#A", "A", now)).toBeNull();
    expect(PLACE_TTL_MS).toBe(10 * 60_000);
  });

  it("E8 the retry marker is stripped before comparing", () => {
    expect(normalizeHref("/?__mock_retry=1#A")).toBe("/#A");
    expect(normalizeHref("http://h:1/?x=2&__mock_retry=1#A/2")).toBe(normalizeHref("http://h:1/?x=2#A/2"));
    expect(restoreY(rec(now - 1000), "/?__mock_retry=1#A", "A", now)).toBe(2400);
  });

  it("E9 another shown mock, or another href, never restores", () => {
    expect(restoreY(rec(now - 1000), "/#A", "C", now)).toBeNull();
    expect(restoreY(rec(now - 1000), "/#C", "A", now)).toBeNull();
    expect(restoreY(null, "/#A", "A", now)).toBeNull();
  });

  it("E10 pin the shown mock only for an empty hash in a non-opaque document", () => {
    expect(pinHash("", "A", false)).toBe("#A");
    expect(pinHash("A", "A", false)).toBeNull();
    expect(pinHash("", "A", true)).toBeNull();
    expect(pinHash("", undefined, false)).toBeNull();
  });

  it("parsePlace rejects malformed records", () => {
    expect(parsePlace(null)).toBeNull();
    expect(parsePlace("{")).toBeNull();
    expect(parsePlace(JSON.stringify({ href: "/", mock: "A", y: "x", at: 1 }))).toBeNull();
    expect(parsePlace(JSON.stringify(rec(5)))).toEqual(rec(5));
  });
});
