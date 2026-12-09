// Forked from pi-blackhole v0.5.20 tests/test-environment.test.ts (MIT, © 2026 k0valik).
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  EXTRA_MARKERS_ENV,
  ROOT_SESSIONS_ENV,
  SUBAGENT_ENV_MARKERS,
} from "../core/subagent-detector.js";

// Ported: the fresh-process run happens in the context-manager package dir (its
// vitest config registers the ported setup.ts) with the installed vitest.
const PACKAGE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const VITEST_BIN = join(
  dirname(createRequire(import.meta.url).resolve("vitest/package.json")),
  "vitest.mjs",
);

describe("test environment isolation", () => {
  it("does not inherit root session ancestry", () => {
    expect(process.env[ROOT_SESSIONS_ENV]).toBeUndefined();
  });

  it("does not inherit custom subagent marker configuration", () => {
    expect(process.env[EXTRA_MARKERS_ENV]).toBeUndefined();
  });

  it("clears inherited markers in a fresh Vitest process", () => {
    const result = spawnSync(
      process.execPath,
      [
        VITEST_BIN,
        "run",
        "src/blackhole/__tests__/test-environment.test.ts",
        "-t",
        "does not inherit",
      ],
      {
        cwd: PACKAGE_ROOT,
        encoding: "utf8",
        env: {
          ...process.env,
          PI_SUBAGENT_CHILD: "1",
          [ROOT_SESSIONS_ENV]: "parent-session",
          [EXTRA_MARKERS_ENV]: "CUSTOM_CHILD_MARKER",
          CUSTOM_CHILD_MARKER: "1",
        },
      },
    );
    expect(result.status, result.stdout + result.stderr).toBe(0);
  });

  it.each(SUBAGENT_ENV_MARKERS.map(({ name }) => name))(
    "does not inherit the %s subagent marker",
    (name) => {
      expect(process.env[name]).toBeUndefined();
    },
  );
});
