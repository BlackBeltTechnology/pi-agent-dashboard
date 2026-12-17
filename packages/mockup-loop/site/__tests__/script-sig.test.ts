/**
 * L1 — a stable signature of a frame's whole script: a hot update that changes any field (not just a caption) unloads
 * a started pane. See change: fix-mock-site-stability (design D2, test-plan #E16).
 */
import { describe, expect, it } from "vitest";
import type { ScriptStep } from "../script.ts";
import { scriptSig } from "../script-sig.ts";

const base = (): ScriptStep[] => [
  { say: "Open", target: "open", act: "click" },
  { say: "Type", target: "q", act: "type", text: "hi", expect: (d) => !!d.body },
];

describe("scriptSig", () => {
  it("E16 same captions, one target changed: signatures differ; identical scripts are equal", () => {
    const a = base();
    const b = base();
    b[0] = { ...b[0], target: "open-2" };
    expect(scriptSig(a)).not.toBe(scriptSig(b));
    expect(scriptSig(base())).toBe(scriptSig(base()));
  });

  it("functions count by source text; key order does not matter; no script is empty", () => {
    const a = base();
    const b = base();
    b[1] = { ...b[1], expect: (d) => !d.body };
    expect(scriptSig(a)).not.toBe(scriptSig(b));
    expect(scriptSig([{ act: "wait", say: "x" }])).toBe(scriptSig([{ say: "x", act: "wait" }]));
    expect(scriptSig(undefined)).toBe("");
  });

  it("a fixtures change (source text) changes the signature; same fixtures, same signature", () => {
    const fa = () => ({ routes: { "GET /a": 1 } }) as never;
    const fb = () => ({ routes: { "GET /a": 2 } }) as never;
    expect(scriptSig(base(), fa)).not.toBe(scriptSig(base(), fb));
    expect(scriptSig(base(), fa)).toBe(scriptSig(base(), fa));
    expect(scriptSig(base(), fa)).not.toBe(scriptSig(base()));
  });

  it("a factory-local constant read by a returned handler, and a RegExp, count", () => {
    const f1 = () => { const value = 1; return { http: { "GET /a": () => value } } as never; };
    const f2 = () => { const value = 2; return { http: { "GET /a": () => value } } as never; };
    expect(scriptSig(undefined, f1)).not.toBe(scriptSig(undefined, f2));
    const r1 = () => ({ passthrough: [/a/] }) as never;
    const r2 = () => ({ passthrough: [/b/] }) as never;
    expect(scriptSig(undefined, r1)).not.toBe(scriptSig(undefined, r2));
  });
});
