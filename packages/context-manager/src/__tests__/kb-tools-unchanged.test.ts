// The kb tools stay unchanged in this phase (test-plan #E33, K8): with the kernel `active` the registered
// `kb_search`/`kb_get`/`kb_neighbors`/`kb_guard_pause` definitions (description, parameter schema) are
// byte-equal to the kernel-disabled run, and `kb_search "session start"` prints the same bytes.
// Exemplar: packages/kb-extension/src/__tests__/kb-search-tool.test.ts. See change: context-manager-kernel (task 9.5).
import { afterEach, describe, expect, it } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension } from "./helpers/chassis-fixtures.js";
import { createFakePi, type FakePi } from "./helpers/fake-pi.js";
import { kbFake } from "./helpers/kb-rig.js";
import { useLessonsRig } from "./helpers/lessons-rig.js";
import { detailsOf, kbCall, textOf, writeDoc, writeKbConfig } from "./helpers/tool-rig.js";

const rig = useLessonsRig();
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
});

const KB_TOOLS = ["kb_search", "kb_get", "kb_neighbors", "kb_guard_pause"];
const definitions = (fake: FakePi): string =>
  JSON.stringify(
    KB_TOOLS.map((name) => {
      const t = fake.getAllTools().find((x) => x.name === name);
      return t && { name: t.name, description: t.description, parameters: t.parameters };
    }),
  );

describe("E33: the kb tools are unchanged by the kernel", () => {
  it("definitions and `kb_search \"session start\"` are byte-equal with the kernel active and disabled", async () => {
    writeKbConfig(rig.root, ["docs"]);
    writeDoc(rig.root, "docs/session.md", "Session lifecycle", { "Session start": "what happens at session start: the bridge registers and the doctrine is injected" });

    const active = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), kbFake()] });
    await active.start();
    expect(active.getAllTools().some((t) => t.name === "context_search")).toBe(true); // the kernel really is active
    const onDefs = definitions(active);
    const onOut = await kbCall(active, "kb_search", { query: "session start" });

    process.env.PI_CONTEXT_MANAGER = "0";
    const off = createFakePi({ cwd: rig.root, extensions: [kernelExtension(rig.loadDir), kbFake()] });
    await off.start();
    expect(off.getAllTools().some((t) => t.name === "context_search")).toBe(false);

    expect(onDefs).toBe(definitions(off));
    expect(JSON.parse(onDefs).every((d: unknown) => d)).toBe(true); // all four are registered
    expect(textOf(onOut)).toContain("session.md");
    const offOut = await kbCall(off, "kb_search", { query: "session start" });
    expect(textOf(onOut)).toBe(textOf(offOut));
    expect(detailsOf(onOut)).toEqual(detailsOf(offOut));
    // all four stay active beside the kernel's tools
    for (const n of KB_TOOLS) expect(active.getActiveTools()).toContain(n);
  });
});
