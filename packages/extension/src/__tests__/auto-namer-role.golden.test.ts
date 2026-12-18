/**
 * Task 1.7: auto-naming goldens for every naming/fast assignment combination
 * of the parity corpus (`fixture.naming.configs`). Drives the bridge namer
 * (`createAutoNamer`) with the bridge's own `resolveNamingModel` over
 * providers.json on disk, and records the naming selection, the registry
 * lookup, the applied name, and the exact `auto_name_error` stop text with its
 * embedded reason. Seam: bridge namer. See change: extract-roles-from-core.
 */
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import {
  loadAliasFixture,
  useTmpHome,
  writeProvidersJson,
} from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { createAutoNamer } from "../auto-session-namer.js";
import { resolveNamingModel } from "../role-manager.js";

vi.mock("node:os", async (orig) =>
  (await import("../../../dashboard-plugin-runtime/src/test-support/fixture-home.js")).mockOsHomedir(await orig()),
);

const fixture = loadAliasFixture();
let tmp: ReturnType<typeof useTmpHome>;
beforeAll(() => {
  tmp = useTmpHome();
});
afterAll(() => tmp.restore());

describe("auto-naming goldens", () => {
  for (const config of fixture.naming.configs) {
    it(`auto-name/${config}`, async () => {
      writeProvidersJson(tmp.home, fixture.configs[config] ?? null);
      const finds: string[][] = [];
      const streamed: unknown[] = [];
      const errors: string[] = [];
      const outcomes: unknown[] = [];
      const applied: string[] = [];
      const namer = createAutoNamer({
        getAutoNameSessions: () => true,
        resolveNamingModel,
        getRegistry: () => ({
          find: (provider: string, id: string) => {
            finds.push([provider, id]);
            return fixture.registry.find((m) => m.provider === provider && m.id === id);
          },
          getApiKeyAndHeaders: async () => ({ apiKey: "sk-test", headers: {} }),
        }),
        loadStreamSimple: async () => (model: unknown) => {
          streamed.push(model);
          return (async function* () {
            yield { type: "text_delta", delta: "Auth Refactor" };
            yield { type: "done", reason: "stop", message: { content: [] } };
          })();
        },
        getTranscript: () => ({ userMsg: "Refactor the auth middleware for tokens", assistantReply: "on it" }),
        applyName: (t: string) => applied.push(t),
        reportUserRename: () => {},
        emitError: (r: string) => errors.push(r),
        reportOutcome: (o: unknown) => outcomes.push(o),
        persistState: () => {},
      } as never);
      await namer.maybeName();
      assertGolden(`auto-name/${config}`, {
        selection: resolveNamingModel(),
        finds,
        streamed,
        applied,
        autoNameError: errors,
        outcomes,
      });
    });
  }
});
