// @vitest-environment node
/**
 * Task 1.6: system-one server LlmCaller role goldens — `snapshot([ref])` then
 * `isLocal` + `call` per parity-corpus case against a providers.json file,
 * recording the resolved model handed to `streamSimple` or the exact error.
 * See change: extract-roles-from-core.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, it } from "vitest";
import { loadAliasFixture } from "../../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { createServerLlmCaller } from "../llm-caller.js";

const fixture = loadAliasFixture();
const dir = mkdtempSync(join(tmpdir(), "s1-golden-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function runtime(streamed: unknown[]) {
  return {
    getModelRegistry: async () => ({
      find: async (provider: string, id: string) => fixture.registry.find((m) => m.provider === provider && m.id === id) ?? null,
      getApiKeyAndHeaders: async () => ({ apiKey: "k", headers: {} }),
    }),
    streamSimple: (opts: { model: unknown }) => {
      streamed.push(opts.model);
      return (async function* () {
        yield { type: "done", message: { content: [{ type: "text", text: '{"answers":{"n":{"noul":0.5}}}' }] } };
      })();
    },
  };
}

describe("system-one LlmCaller role goldens", () => {
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, async () => {
      const raw = fixture.configs[config] ?? null;
      const path = join(dir, `${config}.json`);
      if (raw !== null) writeFileSync(path, raw);
      const streamed: unknown[] = [];
      const caller = await createServerLlmCaller(runtime(streamed) as never, path).snapshot([ref]);
      let call: unknown;
      try {
        call = await caller.call({ role: ref, state: "s", questions: [] as never, signal: new AbortController().signal });
      } catch (err) {
        call = { error: (err as Error).message };
      }
      assertGolden(`entry-system-one/${caseId}`, { local: caller.isLocal(ref), call, streamed });
    });
  }
});
