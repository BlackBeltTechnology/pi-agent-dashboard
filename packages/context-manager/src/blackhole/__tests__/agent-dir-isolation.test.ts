// Part of the pi-blackhole fork; not upstream code.
/**
 * The ported `setup.ts` (registered through `setupFiles`) pins
 * `PI_CODING_AGENT_DIR` to a fresh temp dir and clears the subagent markers
 * before any test file loads (task 1.3a; test-plan #E61).
 *
 * The "parent env" half runs a child vitest process whose environment carries
 * the real `~/.pi/agent` and both markers; the in-process half checks the pin
 * and the re-pin after a test deletes the variable.
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { isSafeTestAgentDir } from "./agent-dir-guard.js";

const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

describe("test agent dir isolation (in-process)", () => {
  it("pins PI_CODING_AGENT_DIR strictly under the OS temp dir without a .pi segment", () => {
    const dir = process.env.PI_CODING_AGENT_DIR;
    expect(dir).toBeTruthy();
    expect(isSafeTestAgentDir(dir)).toBe(true);
    expect(dir?.split(sep)).not.toContain(".pi");
    expect(resolve(dir as string).startsWith(resolve(tmpdir()) + sep)).toBe(true);
  });

  it("starts with the subagent markers cleared", () => {
    expect(process.env.PI_BLACKHOLE_ROOT_SESSIONS).toBeUndefined();
    expect(process.env.PI_BLACKHOLE_SUBAGENT_MARKERS).toBeUndefined();
  });

  describe("re-pin", () => {
    let pinned: string | undefined;
    it("deleting PI_CODING_AGENT_DIR in one test …", () => {
      pinned = process.env.PI_CODING_AGENT_DIR;
      delete process.env.PI_CODING_AGENT_DIR;
      expect(process.env.PI_CODING_AGENT_DIR).toBeUndefined();
    });
    it("… is re-pinned before the next", () => {
      expect(process.env.PI_CODING_AGENT_DIR).toBe(pinned);
      expect(isSafeTestAgentDir(process.env.PI_CODING_AGENT_DIR)).toBe(true);
    });
  });
});

describe("test agent dir isolation (parent env with the real agent dir)", () => {
  it("discards the inherited ~/.pi/agent and both markers", () => {
    // A throwaway vitest project outside the package glob that loads only the
    // ported setup.ts, run with the real agent dir and both markers inherited.
    const tmp = mkdtempSync(join(tmpdir(), "bh-isolation-probe-"));
    try {
      const here = dirname(fileURLToPath(import.meta.url));
      const probe = join(tmp, "probe.test.ts");
      const result = join(tmp, "result.json");
      writeFileSync(
        probe,
        [
          'import { writeFileSync } from "node:fs";',
          `import { isSafeTestAgentDir } from ${JSON.stringify(join(here, "agent-dir-guard.ts"))};`,
          'test("probe", () => {',
          `  writeFileSync(${JSON.stringify(result)}, JSON.stringify({ dir: process.env.PI_CODING_AGENT_DIR ?? null, safe: isSafeTestAgentDir(process.env.PI_CODING_AGENT_DIR), root: process.env.PI_BLACKHOLE_ROOT_SESSIONS ?? null, markers: process.env.PI_BLACKHOLE_SUBAGENT_MARKERS ?? null }));`,
          "});",
          "",
        ].join("\n"),
      );
      const config = join(tmp, "vitest.config.mjs");
      writeFileSync(
        config,
        `export default { test: { globals: true, root: ${JSON.stringify(tmp)}, include: ["probe.test.ts"], setupFiles: [${JSON.stringify(join(here, "setup.ts"))}] } };\n`,
      );
      const realAgentDir = join(homedir(), ".pi", "agent");
      const res = spawnSync("npx", ["vitest", "run", "--config", config], {
        cwd: PACKAGE_ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          PI_CODING_AGENT_DIR: realAgentDir,
          PI_BLACKHOLE_ROOT_SESSIONS: "root-session-1",
          PI_BLACKHOLE_SUBAGENT_MARKERS: "SOME_MARKER",
        },
        timeout: 120_000,
      });
      const out = `${res.stdout}\n${res.stderr}`;
      expect(existsSync(result), out).toBe(true);
      const seen = JSON.parse(readFileSync(result, "utf8")) as {
        dir: string | null;
        safe: boolean;
        root: string | null;
        markers: string | null;
      };
      expect(seen.dir).not.toBe(realAgentDir);
      expect(seen.safe).toBe(true);
      expect(seen.root).toBeNull();
      expect(seen.markers).toBeNull();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }, 150_000);
});
