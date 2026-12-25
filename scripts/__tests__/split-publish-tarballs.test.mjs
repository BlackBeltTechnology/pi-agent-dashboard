import { describe, expect, it } from "vitest";
import { splitTarballs } from "../lib/split-publish-tarballs.mjs";

const ROOT = "@blackbelt-technology/pi-agent-dashboard";
const tgz = (name, dependencies = {}, extra = {}) => ({
  file: `${name}.tgz`,
  manifest: { name, dependencies, ...extra },
});

describe("splitTarballs", () => {
  it("separates the root closure from the separately published packages", () => {
    const out = splitTarballs([tgz(ROOT, { server: "1" }), tgz("server", { ajv: "8" }), tgz("extra"), tgz("hidden", {}, { private: true })]);
    expect(out.closure).toEqual([`${ROOT}.tgz`, "server.tgz"]);
    expect(out.optional).toEqual([{ file: "extra.tgz", siblings: [] }]);
  });

  it("lists transitive siblings outside the closure, so an unpublished one is installed locally", () => {
    const out = splitTarballs([
      tgz(ROOT, { server: "1" }),
      tgz("server"),
      tgz("api", { server: "1" }),
      tgz("cli", { api: "1" }),
      tgz("ext", {}, { optionalDependencies: { cli: "1" } }),
    ]);
    expect(out.optional).toEqual([
      { file: "api.tgz", siblings: [] },
      { file: "cli.tgz", siblings: ["api.tgz"] },
      { file: "ext.tgz", siblings: ["api.tgz", "cli.tgz"] },
    ]);
  });

  it("does not supply a private sibling: users cannot install it", () => {
    const out = splitTarballs([tgz(ROOT), tgz("ext", { secret: "1" }), tgz("secret", {}, { private: true })]);
    expect(out.optional).toEqual([{ file: "ext.tgz", siblings: [] }]);
  });
});
