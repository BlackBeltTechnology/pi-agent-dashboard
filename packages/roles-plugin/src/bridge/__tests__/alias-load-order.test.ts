/**
 * Task 3.5 (seam: bridge load order): the roles plugin bridge entry registers
 * its `model:expand-alias` listener synchronously while pi loads extensions,
 * so it is in place before ANY `session_start` handler runs — including a core
 * consumer registered before the plugin (e.g. the default-model apply). The
 * same check fails for an entry that defers registration to `session_start`.
 * See change: extract-roles-from-core.
 */
import * as piAgent from "@earendil-works/pi-coding-agent";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { useTmpHome, writeProvidersJson } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import activateRolesBridge from "../index.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

interface PiEventBus {
  emit(channel: string, data: unknown): void;
  on(channel: string, handler: (data: unknown) => unknown): () => void;
}
const { createEventBus } = piAgent as unknown as { createEventBus: () => PiEventBus };

type Factory = (pi: { events: PiEventBus; on: (name: string, fn: () => unknown) => void }) => void;

/**
 * Load `factories` in order like pi does (each runs to completion), then fire
 * `session_start`. A core consumer, loaded FIRST, expands `@fast` in its
 * `session_start` handler. Returns what it saw.
 */
async function expandSeenAtSessionStart(plugin: Factory): Promise<Record<string, unknown>> {
  const bus = createEventBus();
  const lifecycle: Array<() => unknown> = [];
  const pi = { events: bus, on: (name: string, fn: () => unknown) => void (name === "session_start" && lifecycle.push(fn)) };
  const seen: Record<string, unknown> = {};
  const coreConsumer: Factory = (p) =>
    p.on("session_start", () => {
      const probe: Record<string, unknown> = { ref: "@fast" };
      p.events.emit("model:expand-alias", probe);
      Object.assign(seen, probe);
    });
  coreConsumer(pi);
  plugin(pi);
  for (const fn of lifecycle) await fn();
  return seen;
}

let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
  writeProvidersJson(tmp.home, JSON.stringify({ roles: { fast: "anthropic/claude-haiku-4-5" } }));
});
afterAll(() => tmp.restore());

describe("bridge load order", () => {
  it("the roles bridge entry answers model:expand-alias before session_start handlers run", async () => {
    expect(await expandSeenAtSessionStart((pi) => activateRolesBridge(pi))).toEqual({
      ref: "@fast",
      literal: "anthropic/claude-haiku-4-5",
    });
  });

  it("registers synchronously: presence + expansion answer right after activate returns", () => {
    const bus = createEventBus();
    activateRolesBridge({ events: bus });
    const presence = { prefixes: [] as string[] };
    bus.emit("model:alias-providers", presence);
    expect(presence.prefixes).toEqual(["@"]);
  });

  it("the same check fails for an entry that defers registration to session_start", async () => {
    const deferred: Factory = (pi) => pi.on("session_start", () => activateRolesBridge({ events: pi.events }));
    const seen = await expandSeenAtSessionStart(deferred);
    expect(seen.literal).toBeUndefined();
    expect(seen).toEqual({ ref: "@fast" });
  });
});
