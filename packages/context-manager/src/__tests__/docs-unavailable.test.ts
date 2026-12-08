// The missing docs provider (test-plan #X4): kb-extension is not loaded, so `docs` is `unavailable` and says
// `(docs unavailable)`, never the abstention text `(no confident match)`.
// Exemplar: the fake-pi runner (helpers/fake-pi.ts). See change: context-manager-kernel (task 9.6).
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { detailsOf, get, search, textOf } from "./helpers/tool-rig.js";

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const boot = async () => {
  const fake = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir)] }); // no kb-extension
  await fake.start();
  return fake;
};

describe("X4: docs provider missing", () => {
  it("`context_search {scope:\"docs\"}` returns `(docs unavailable)`, not the abstention text, with outcome `unavailable`", async () => {
    const r = await search(await boot(), { query: "anything", scope: "docs" });
    expect(textOf(r)).toBe("(docs unavailable)");
    expect(textOf(r)).not.toContain("no confident match");
    expect(detailsOf(r).outcomes).toEqual({ docs: "unavailable" });
  });

  it("the default call (no scope) says the same; json frames it with `[]`", async () => {
    const fake = await boot();
    expect(textOf(await search(fake, { query: "anything" }))).toBe("(docs unavailable)");
    expect(textOf(await search(fake, { query: "anything", format: "json" }))).toBe("(docs unavailable)\n[]");
  });

  it("in a fusion the line is tagged and the other scopes still answer", async () => {
    const r = await search(await boot(), { query: "anything", scope: ["docs", "web"] });
    expect(textOf(r)).toBe("[docs] (docs unavailable)");
    expect(detailsOf(r).outcomes).toEqual({ docs: "unavailable", web: "empty" });
  });

  it("`context_get` on docs and neighbours report `(docs unavailable)` untagged", async () => {
    const fake = await boot();
    expect(textOf(await get(fake, { ref: "a.md" }))).toBe("(docs unavailable)");
    expect(textOf(await get(fake, { ref: "a.md", neighbors: 1 }))).toBe("(docs unavailable)");
  });
});
