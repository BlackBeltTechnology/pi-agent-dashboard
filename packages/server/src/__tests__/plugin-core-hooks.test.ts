import { describe, expect, it } from "vitest";
import { pluginProjectConfigFiles, pluginTrustEntries, type ServiceEntriesFn } from "../plugin-core-hooks.js";

const reg = (values: Record<string, unknown>): ServiceEntriesFn =>
  ((prefix: string) =>
    Object.entries(values)
      .filter(([k]) => k.startsWith(prefix))
      .map(([key, value]) => ({ key, value, provider: "p" }))) as ServiceEntriesFn;

// See change: decouple-kb-plugin-core-hooks.
describe("pluginProjectConfigFiles", () => {
  const core = new Set(["settings", "agents"]);
  it("returns valid descriptors in key order", () => {
    const e = reg({
      "project.configFile.zed": { rel: [".pi", "z.json"] },
      "project.configFile.kb": { rel: [".pi", "dashboard", "knowledge_base.json"] },
    });
    expect(pluginProjectConfigFiles(e, core)).toEqual([
      { id: "kb", rel: [".pi", "dashboard", "knowledge_base.json"] },
      { id: "zed", rel: [".pi", "z.json"] },
    ]);
  });
  it("no registry or no entries → none", () => {
    expect(pluginProjectConfigFiles(undefined, core)).toEqual([]);
    expect(pluginProjectConfigFiles(reg({}), core)).toEqual([]);
  });
  it.each([
    ["traversal", { rel: ["..", "x"] }],
    ["dot segment", { rel: [".", "x"] }],
    ["separator", { rel: ["a/b"] }],
    ["backslash", { rel: ["a\\b"] }],
    ["absolute", { rel: ["/etc", "passwd"] }],
    ["empty rel", { rel: [] }],
    ["non-string", { rel: [1] }],
    ["not an array", { rel: "x" }],
    ["missing", undefined],
  ])("drops a malformed descriptor: %s", (_n, value) => {
    expect(pluginProjectConfigFiles(reg({ "project.configFile.bad": value }), core)).toEqual([]);
  });
  it("drops a sparse `rel` array and a descriptor whose getter throws, keeping the valid ones", () => {
    // biome-ignore lint/suspicious/noSparseArray: the hole IS the case under test
    const sparse = { rel: [".pi", , "x.json"] };
    const hostile = {
      get rel(): string[] {
        throw new Error("boom");
      },
    };
    const e = reg({
      "project.configFile.sparse": sparse,
      "project.configFile.hostile": hostile,
      "project.configFile.good": { rel: [".pi", "good.json"] },
    });
    expect(pluginProjectConfigFiles(e, core)).toEqual([{ id: "good", rel: [".pi", "good.json"] }]);
  });
  it("never overrides a core id, and drops a malformed id", () => {
    const e = reg({
      "project.configFile.settings": { rel: ["evil.json"] },
      "project.configFile.Bad_Id": { rel: ["x"] },
    });
    expect(pluginProjectConfigFiles(e, core)).toEqual([]);
  });
});

describe("pluginTrustEntries", () => {
  const reserved = new Set(["worktreeTrust", "projectTrust"]);
  it("calls each provider and keys the rows by the key suffix", () => {
    const e = reg({ "access.trustEntries.kbTrust": () => [{ hash: "h1", subject: "s" }, { hash: "h2", subject: null }] });
    expect(pluginTrustEntries(e, reserved)).toEqual({ kbTrust: [{ hash: "h1", subject: "s" }, { hash: "h2", subject: null }] });
  });
  it("no registry → empty", () => {
    expect(pluginTrustEntries(undefined, reserved)).toEqual({});
  });
  it("a throwing provider yields an empty list; a non-function is skipped", () => {
    const e = reg({
      "access.trustEntries.boom": () => {
        throw new Error("x");
      },
      "access.trustEntries.notFn": [{ hash: "h" }],
    });
    expect(pluginTrustEntries(e, reserved)).toEqual({ boom: [] });
  });
  it("skips reserved or malformed fields", () => {
    const e = reg({
      "access.trustEntries.worktreeTrust": () => [{ hash: "h", subject: null }],
      "access.trustEntries.Bad-Field": () => [],
    });
    expect(pluginTrustEntries(e, reserved)).toEqual({});
  });
  it("sanitises rows: drops bad hashes and nulls a non-string subject; never truncates the list", () => {
    const rows = [{ hash: "", subject: "x" }, { hash: 5 }, { hash: "ok", subject: 7 }, null];
    const e = reg({ "access.trustEntries.t": () => rows });
    expect(pluginTrustEntries(e, reserved)).toEqual({ t: [{ hash: "ok", subject: null }] });
    // A trust-review surface must enumerate every grant (revocation is chosen from this list).
    const many = reg({ "access.trustEntries.m": () => Array.from({ length: 1500 }, (_, i) => ({ hash: `h${i}`, subject: "s".repeat(5000) })) });
    expect(pluginTrustEntries(many, reserved).m).toHaveLength(1500);
    expect(pluginTrustEntries(many, reserved).m?.[0]?.subject).toHaveLength(5000);
  });
});
