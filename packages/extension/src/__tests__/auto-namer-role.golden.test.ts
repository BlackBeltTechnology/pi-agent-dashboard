/**
 * Task 1.7: auto-naming goldens for every naming/fast assignment combination
 * of the parity corpus (`fixture.naming.configs`). Drives the bridge namer
 * (`createAutoNamer`) with the bridge's own `resolveNamingModel` — since P4
 * over the alias seam on pi's real bus (`model:alias-defaults` +
 * `model:expand-alias`) with the recorded fixture provider attached — and
 * records the naming selection, the registry
 * lookup, the applied name, and the exact `auto_name_error` stop text with its
 * embedded reason. Seam: bridge namer. See change: extract-roles-from-core.
 */
import * as piAgent from "@earendil-works/pi-coding-agent";
import { describe, it } from "vitest";
import { attachFixtureBusProvider, loadAliasFixture } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { createAutoNamer } from "../auto-session-namer.js";
import { resolveNamingModel as resolveOnBus } from "../naming-model.js";
import type { PiEventBus } from "./helpers/alias-seam-harness.js";

const { createEventBus } = piAgent as unknown as { createEventBus: () => PiEventBus };
const fixture = loadAliasFixture();

describe("auto-naming goldens", () => {
  for (const config of fixture.naming.configs) {
    it(`auto-name/${config}`, async () => {
      const bus = createEventBus();
      attachFixtureBusProvider(bus, () => config);
      const resolveNamingModel = () => resolveOnBus(bus, undefined);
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
        // The selection fields recorded on develop (`refs` is the new stop-text input).
        selection: (({ refs: _refs, ...selection }) => selection)(resolveNamingModel()),
        finds,
        streamed,
        applied,
        autoNameError: errors,
        outcomes,
      });
    });
  }
});
