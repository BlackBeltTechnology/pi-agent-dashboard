// `context` hook of the chassis (test-plan #X2): consumers receive the messages as returned
// before them and returned `messages` replace them; a consumer that throws is skipped with
// one `[context-manager]` warning per consumer per session, the result equals the other
// consumers' output.
// See change: context-manager-blackhole-fork (task 2.8).
import { describe, expect, it } from "vitest";
import type { Consumer } from "../chassis.js";
import { binder, kernelExtension, useKernelEnv } from "./helpers/chassis-fixtures.js";
import { createFakePi } from "./helpers/fake-pi.js";

const env = useKernelEnv();

type Msg = { role: string; content: string };
const user = (content: string): Msg => ({ role: "user", content });
const add = (text: string) => (event: Record<string, unknown>) => ({ messages: [...(event.messages as Msg[]), user(text)] });
const warnings = (): string[] => env.warn.mock.calls.map((c) => String(c[0])).filter((m) => m.startsWith("[context-manager]") && m.includes("threw"));

const boot = async (consumers: Consumer[]) => {
  const fake = createFakePi({ cwd: env.cwd, extensions: [kernelExtension(env.loadDir), binder("o", () => consumers)] });
  await fake.start();
  return fake;
};
const build = async (fake: Awaited<ReturnType<typeof boot>>, messages: Msg[]) =>
  (await fake.emit("context", { messages }))[0] as { messages?: Msg[] } | undefined;

describe("context consumers", () => {
  it("messages chain: each consumer sees what the ones before it returned", async () => {
    const fake = await boot([
      { hook: "context", order: 2, fn: add("b") },
      { hook: "context", order: 1, fn: add("a") },
    ]);
    expect((await build(fake, [user("base")]))?.messages).toEqual([user("base"), user("a"), user("b")]);
  });

  it("a consumer returning nothing leaves the messages; no change at all → no result", async () => {
    const fake = await boot([{ hook: "context", order: 1, fn: () => undefined }]);
    expect(await build(fake, [user("base")])).toBeUndefined();
  });

  it("X2: a throwing consumer → messages equal the other consumers' output, one warning for it over 5 builds", async () => {
    const fake = await boot([
      { hook: "context", order: 1, fn: () => { throw new Error("ctx boom"); } },
      { hook: "context", order: 2, fn: add("ok") },
    ]);
    for (let i = 0; i < 5; i++) expect((await build(fake, [user("base")]))?.messages).toEqual([user("base"), user("ok")]);
    const w = warnings();
    expect(w).toHaveLength(1);
    expect(w[0]).toContain("o/context#0");
    expect(w[0]).toContain("ctx boom");
  });

  it("a consumer that throws after returning nothing does not discard earlier output", async () => {
    const fake = await boot([
      { hook: "context", order: 1, fn: add("a") },
      { hook: "context", order: 2, fn: () => { throw new Error("boom"); } },
    ]);
    expect((await build(fake, [user("base")]))?.messages).toEqual([user("base"), user("a")]);
  });
});
