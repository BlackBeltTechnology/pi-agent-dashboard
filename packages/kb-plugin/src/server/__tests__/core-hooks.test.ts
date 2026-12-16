import { describe, expect, it, vi } from "vitest";

const { listTrustedSources } = vi.hoisted(() => ({
  listTrustedSources: vi.fn(() => [{ hash: "h1", subject: "git:x" }, { hash: "h2", subject: null }]),
}));
vi.mock("@blackbelt-technology/pi-dashboard-kb", () => ({ listTrustedSources }));

import { provideCoreHooks } from "../core-hooks.js";

// See change: decouple-kb-plugin-core-hooks.
describe("kb core-hook contributions", () => {
  const collect = () => {
    const provided = new Map<string, unknown>();
    provideCoreHooks((name, value) => provided.set(name, value));
    return provided;
  };

  it("contributes the knowledge_base.json project config file", () => {
    expect(collect().get("project.configFile.kb")).toEqual({ rel: [".pi", "dashboard", "knowledge_base.json"] });
  });

  it("contributes a read-only trust provider listing the kb source-trust store", () => {
    const provider = collect().get("access.trustEntries.kbTrust") as () => unknown;
    expect(provider()).toEqual([{ hash: "h1", subject: "git:x" }, { hash: "h2", subject: null }]);
    expect(listTrustedSources).toHaveBeenCalled();
  });

  it("contributes nothing else", () => {
    expect([...collect().keys()].sort()).toEqual(["access.trustEntries.kbTrust", "project.configFile.kb"]);
  });
});
