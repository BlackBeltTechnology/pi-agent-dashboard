/**
 * Task 1.4: `model:resolve` probe goldens on pi's REAL event bus
 * (`createEventBus`: synchronous emit, swallowed async handler errors) for
 * every parity-corpus row, incl. `@role:<level>` (today: swallowed throw →
 * empty probe). Each case records the probe right after the synchronous emit
 * AND once handlers settled, so a field filled only after an `await` shows.
 *
 * Corpus rows + providers.json come from the recorded fixture alias provider
 * (core never loads the roles plugin). Seam: `pi.events` `model:resolve`.
 *
 * No alias provider here. P7 deleted the in-core fallback, so a literal row
 * still matches its `model-resolve/*` golden while every `@` row gets the
 * generic no-provider error (the `@` goldens are asserted with the fixture
 * provider in `model-resolve-alias.golden.test.ts`).
 * See change: extract-roles-from-core.
 */
import { noAliasProviderError } from "@blackbelt-technology/pi-dashboard-shared/model-alias.js";
import * as piAgent from "@earendil-works/pi-coding-agent";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

/** pi's real bus. Typed locally: pi's `index.d.ts` re-exports it via a `.ts` specifier tsc does not follow. */
interface PiEventBus {
  emit(channel: string, data: unknown): void;
  on(channel: string, handler: (data: unknown) => unknown): () => void;
}
const { createEventBus } = piAgent as unknown as { createEventBus: () => PiEventBus };

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
let bus: PiEventBus;

function registry() {
  const models = fixture.registry.map((m) => ({ ...m, name: m.id }));
  return {
    find: (provider: string, id: string) => models.find((m) => m.provider === provider && m.id === id),
    getAll: () => models,
    getApiKeyAndHeaders: async (m: { provider: string }) => ({ ok: true, apiKey: `key-${m.provider}`, headers: {} }),
  };
}

/** JSON view of a probe; the Model object is reduced to provider/id. */
function view(probe: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...probe };
  const model = probe.model as { provider?: string; id?: string } | undefined;
  if (model) out.model = { provider: model.provider, id: model.id };
  return JSON.parse(JSON.stringify(out));
}

const settle = () => new Promise((r) => setTimeout(r, 10));

beforeAll(async () => {
  tmp = useTmpHome();
  vi.spyOn(console, "error").mockImplementation(() => {}); // the real bus logs swallowed handler errors
  bus = createEventBus();
  const lifecycle = new Map<string, Array<(e: unknown, c: unknown) => unknown>>();
  const pi = {
    events: bus,
    on: (name: string, fn: (e: unknown, c: unknown) => unknown) => lifecycle.set(name, [...(lifecycle.get(name) ?? []), fn]),
    registerProvider: () => {},
    unregisterProvider: () => {},
    setModel: async () => {},
  };
  const { activate } = await import("../provider-register.js");
  activate(pi as never);
  for (const fn of lifecycle.get("session_start") ?? []) {
    await fn({}, { modelRegistry: registry(), model: null, ui: { notify: () => {} } });
  }
});
afterAll(() => tmp.restore());

describe("model:resolve goldens (real pi event bus)", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, async () => {
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      const probe: Record<string, unknown> = { ref };
      bus.emit("model:resolve", probe);
      const sync = view(probe);
      await settle();
      const id = `model-resolve/${caseId}`;
      if (ref.startsWith("@")) {
        const generic = { ref, error: noAliasProviderError(ref) };
        expect({ sync, settled: view(probe) }).toStrictEqual({ sync: generic, settled: generic });
        return;
      }
      assertGolden(id, { sync, settled: view(probe) });
    });
  }
});
