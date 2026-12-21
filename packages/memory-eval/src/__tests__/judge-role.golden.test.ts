/**
 * Task 1.6: memory-eval judge resolution goldens — `resolveJudge(ref, file)`
 * per parity-corpus case (and the default `@review` per config), recording the
 * resolved judge or the exact CLI error (providers path normalised).
 * See change: extract-roles-from-core.
 */
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, it } from "vitest";
import { loadAliasFixture } from "../../../dashboard-plugin-runtime/src/test-support/alias-fixture.js";
import { assertGolden } from "../../../dashboard-plugin-runtime/src/test-support/assert-golden.js";
import { judgeArgs, resolveJudge } from "../judge.js";

const fixture = loadAliasFixture();
const dir = mkdtempSync(join(tmpdir(), "judge-golden-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

function judge(spec: string | undefined, config: string) {
  const raw = fixture.configs[config] ?? null;
  const file = join(dir, `${config}.json`);
  if (raw !== null) writeFileSync(file, raw);
  try {
    const j = resolveJudge(spec, file);
    return { judge: j, argv: judgeArgs(j.ref) };
  } catch (err) {
    return { error: (err as Error).message.split(file).join("<PROVIDERS>") };
  }
}

describe("memory-eval judge goldens", () => {
  for (const config of Object.keys(fixture.configs)) {
    it(`default @review: ${config}`, () => assertGolden(`entry-memory-eval/${config}|<default>`, judge(undefined, config)));
  }
  for (const [caseId, { config, ref }] of Object.entries(fixture.cases)) {
    it(caseId, () => assertGolden(`entry-memory-eval/${caseId}`, judge(ref, config)));
  }
});
