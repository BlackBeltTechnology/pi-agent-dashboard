// @vitest-environment node
/**
 * The shots committed under `packages/server/welcome/shots/en` (output of `pnpm --filter ./packages/docs-site
 * capture:welcome`, promoted by docs-site `promoteStills`) match the manifest: exactly `{light|dark}/{id}.webp` for
 * every manifest id, real WebP files, within the per-shot budget. Absent directory = nothing captured yet (the
 * figures render their placeholder), which is allowed; a partial or stale set is not.
 *
 * @structural-pin the shipped shots are binary files whose names must equal the manifest ids; only the directory listing and the RIFF/WEBP header can be checked
 *
 * See change: add-welcome-tutorial.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { SHOT_IDS } from "../../capture/shots.manifest";

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.resolve(here, "..", "..", "..", "server", "welcome", "shots", "en");
/** Mirrors docs-site `MAX_STILL_BYTES`. */
const MAX_BYTES = 600 * 1024;

const present = existsSync(dir);
const files = present
  ? readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => path.relative(dir, path.join(e.parentPath, e.name)).split(path.sep).join("/"))
      .sort()
  : [];

describe.skipIf(!present)("shipped shots (en)", () => {
  it("are exactly {light|dark}/{id}.webp for every manifest id", () => {
    const expected = SHOT_IDS.flatMap((id) => ["dark", "light"].map((m) => `${m}/${id}.webp`)).sort();
    expect(files).toEqual(expected);
  });

  it("are WebP files within the size budget", () => {
    for (const f of files) {
      const buf = readFileSync(path.join(dir, f));
      expect(buf.toString("ascii", 0, 4), `${f} RIFF`).toBe("RIFF");
      expect(buf.toString("ascii", 8, 12), `${f} WEBP`).toBe("WEBP");
      expect(statSync(path.join(dir, f)).size, f).toBeLessThanOrEqual(MAX_BYTES);
    }
  });
});
