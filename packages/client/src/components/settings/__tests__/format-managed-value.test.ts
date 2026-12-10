import { describe, expect, it } from "vitest";
import { formatManagedValue } from "../format-managed-value.js";

const HOME = "/Users/u";
describe("formatManagedValue", () => {
  // E32
  it("lists a 12-entry name→path map as 12 entry rows", () => {
    const map = Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`dashboard-p${i}`, `/opt/p${i}/bridge.ts`]));
    const v = formatManagedValue("dashboardPluginBridges", map, { home: HOME });
    expect(v.kind).toBe("entries");
    if (v.kind === "entries") expect(v.entries).toHaveLength(12);
  });

  // E33
  it("parses JSON-text keys; a key that does not parse is shown raw", () => {
    const map = { '{"source":"npm:@b/pi-flows","scope":"user"}': "x", "{broken": "y" };
    const v = formatManagedValue("k", map, { home: HOME });
    if (v.kind !== "entries") throw new Error("expected entries");
    expect(v.entries[0].label).toBe("npm:@b/pi-flows (user)");
    expect(v.entries[1].label).toBe("{broken");
  });

  // E34
  it("substitutes ~ and truncates only above 60 chars; the title keeps the full value", () => {
    const full60 = `${HOME}/${"a".repeat(10)}/${"b".repeat(47)}`; // "~" + 59 chars = 60
    const full61 = `${HOME}/${"a".repeat(10)}/${"b".repeat(48)}`; // 61
    const v = formatManagedValue("k", { a: full60, b: full61 }, { home: HOME });
    if (v.kind !== "entries") throw new Error("expected entries");
    const [a, b] = v.entries;
    expect(a.value).toBe(`~/${"a".repeat(10)}/${"b".repeat(47)}`);
    expect(a.value).toHaveLength(60);
    expect(a.title).toBe(full60);
    expect(b.value).toContain("…");
    expect(b.value.length).toBeLessThanOrEqual(60);
    expect(b.title).toBe(full61);
  });

  // E35
  it("without home shows the full path (no ~), middle-truncated", () => {
    const long = `/Users/u/${"d".repeat(20)}/${"e".repeat(30)}/${"f".repeat(19)}`;
    expect(long).toHaveLength(80);
    const v = formatManagedValue("k", { a: long }, {});
    if (v.kind !== "entries") throw new Error("expected entries");
    expect(v.entries[0].value.startsWith("~")).toBe(false);
    expect(v.entries[0].value).toContain("…");
    expect(v.entries[0].value.length).toBeLessThanOrEqual(60);
    expect(v.entries[0].title).toBe(long);
  });

  // E36
  it("collapses a swapped-pairs map to a mirror summary; a map differing by one entry lists normally", () => {
    const A = { "dashboard-a": "/p/a", "dashboard-b": "/p/b" };
    const B = { "/p/a": "dashboard-a", "/p/b": "dashboard-b" };
    const C = { "/p/a": "dashboard-a", "/p/b": "dashboard-zzz" };
    const all = { A, B };
    const mirror = formatManagedValue("B", B, { home: HOME, all });
    expect(mirror).toMatchObject({ kind: "mirror", mirrorOf: "A", count: 2 });
    const normal = formatManagedValue("C", C, { home: HOME, all: { A, C } });
    expect(normal.kind).toBe("entries");
    // the first map of a pair is not a mirror of its later twin
    expect(formatManagedValue("A", A, { home: HOME, all }).kind).toBe("entries");
  });

  it("scalars render as text", () => {
    expect(formatManagedValue("lastChangelogVersion", "1.2.3", {})).toEqual({ kind: "text", text: '"1.2.3"' });
    expect(formatManagedValue("x", undefined, {})).toEqual({ kind: "text", text: "—" });
  });
});
