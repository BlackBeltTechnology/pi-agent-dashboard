/**
 * The registry readers take `models.json` from pi's agent dir
 * (`PI_CODING_AGENT_DIR`), parse it as pi does, and never open `$HOME`'s copy.
 * test-plan #E01 (task 1.5).
 *
 * See change: add-provider-advanced-settings (D4).
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readBlocks, readModels } from "../registry-singleton.js";

let agentDir: string;
const prev = process.env.PI_CODING_AGENT_DIR;
const homeFile = join(homedir(), ".pi", "agent", "models.json");

beforeEach(() => {
  agentDir = mkdtempSync(join(tmpdir(), "agent-dir-"));
  process.env.PI_CODING_AGENT_DIR = agentDir;
  mkdirSync(join(homedir(), ".pi", "agent"), { recursive: true });
  writeFileSync(homeFile, JSON.stringify({ providers: { "from-home": { baseUrl: "https://home/v1" } } }));
});
afterEach(() => {
  if (prev === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = prev;
  rmSync(agentDir, { recursive: true, force: true });
  rmSync(homeFile, { force: true });
});

describe("registry readers use the agent dir", () => {
  it("reads PI_CODING_AGENT_DIR/models.json with BOM, // comment and trailing comma; HOME copy ignored", () => {
    writeFileSync(
      join(agentDir, "models.json"),
      "\uFEFF// c\n" +
        '{"providers":{"vertex":{"baseUrl":"https://v/v1"},"openai":{"modelOverrides":{"m":{"maxTokens":1}}},' +
        '"bad":"x","corp":{"models":[{"id":"c1"}],},}}',
    );
    const blocks = readBlocks();
    expect(Object.keys(blocks).sort()).toEqual(["corp", "openai", "vertex"]);
    expect(blocks["from-home"]).toBeUndefined();
    expect(readModels().map((m) => `${m.provider}/${m.id}`)).toEqual(["corp/c1"]);
  });
});
