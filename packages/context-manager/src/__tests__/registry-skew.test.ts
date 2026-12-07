// Registry version skew (test-plan #E13): kb-extension binds into `…context-manager.v0`
// while the kernel reads `v1`. kb-extension runs its own hooks and contributes its
// `dox_doctrine` section itself; `/context status` shows `docs: unavailable` and
// `context_search` returns `(docs unavailable)`.
// kb-extension reads its registry key when its module loads, so the skewed instance
// is imported with `Symbol.for` redirected from `v1` to `v0`.
// See change: context-manager-kernel (task 6.4).
import { afterEach, describe, expect, it, vi } from "vitest";
import { REGISTRY_KEY } from "../registry.js";
import { kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi, fromPiFactory } from "./helpers/fake-pi.js";
import { count, DOCTRINE_MARK, GUARD_TEXT, kbFake, searchChain } from "./helpers/kb-rig.js";

const env = useKernelEnv();
const V0 = Symbol.for("pi-dashboard.context-manager.v0");
afterEach(() => {
  delete (globalThis as Record<symbol, unknown>)[REGISTRY_KEY];
  delete (globalThis as Record<symbol, unknown>)[V0];
});

/** kb-extension as it would be built against registry v0. */
async function skewedKb() {
  vi.resetModules();
  const realFor = Symbol.for.bind(Symbol);
  const spy = vi.spyOn(Symbol, "for").mockImplementation((key: string) => realFor(key.replace(/\.v1$/, ".v0")));
  try {
    const mod = await import("../../../kb-extension/src/extension.js");
    return fromPiFactory("kb", mod.default as never);
  } finally {
    spy.mockRestore();
  }
}

describe("registry version skew (E13)", () => {
  it("kb-extension keeps its own doctrine and guard; the kernel reports docs unavailable", async () => {
    // a v0 registry exists for the skewed kb-extension to bind into: the kernel never sees it
    const slots = new WeakMap<object, { providers: Record<string, unknown> }>();
    const v0 = { slots, slot: (sm: object) => (slots.get(sm) ?? slots.set(sm, { providers: {} }).get(sm)) as { providers: Record<string, unknown> } };
    (globalThis as Record<symbol, unknown>)[V0] = v0;
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), await skewedKb()] });
    await fake.start();

    const prompt = await fake.beforeAgentStart({ messageType: "user", prompt: "hi" });
    expect(count(prompt.systemPrompt, DOCTRINE_MARK)).toBe(1);
    expect(prompt.systemPromptOptions.sections.dox_doctrine).toContain(DOCTRINE_MARK);

    expect(slots.get(fake.ctx.sessionManager)?.providers["kb-extension"]).toBeDefined(); // bound into v0, not v1
    const v1 = (globalThis as Record<symbol, { slots: WeakMap<object, { providers: Record<string, unknown> }> }>)[REGISTRY_KEY];
    expect(v1.slots.get(fake.ctx.sessionManager)?.providers["kb-extension"]).toBeUndefined();

    // kb-extension's own guard still fires exactly once (the kernel dispatches none of its bodies)
    expect((await searchChain(fake, "rg")).filter((t) => t.includes(GUARD_TEXT))).toHaveLength(1);

    await fake.runCommand("context", "status");
    expect(fake.notifications.map((n) => n.message).join("\n")).toMatch(/docs: unavailable/);

    const result = (await fake.callTool("context_search", { query: "anything", scope: "docs" })) as { content: { text: string }[] };
    expect(result.content[0].text).toBe("(docs unavailable)");
  });

  it("with matching versions the same session reports docs available", async () => {
    const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), kbFake()] });
    await fake.start();
    await fake.runCommand("context", "status");
    // the full report (11.2) prints the docs scope as a chunk count or `empty`; `unavailable` is the skew case above
    expect(fake.notifications.map((n) => n.message).join("\n")).toMatch(/docs: (\d+ chunks|empty)/);
  });
});
