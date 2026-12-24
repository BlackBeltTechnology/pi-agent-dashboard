/**
 * Pin the Windows-bundle Node copy step in
 * `packages/electron/scripts/docker-make.sh`.
 *
 * The Windows branch of docker-make.sh used to copy only `node.exe`
 * and `node_modules/`, leaving `npm.cmd` and `npx.cmd` out of the
 * bundled `<app>/resources/node/` directory. As a result `where npm`
 * returned nothing on a fresh Windows install — and the Settings →
 * Pi Ecosystem **Update** button failed with `npm update exited with
 * code 1`. This test greps the script text so the regression cannot
 * land silently.
 *
 * See change: embed-managed-node-runtime (task 1.2).
 */

import fs from "node:fs";
import path from "node:path";
import url from "node:url";
import { describe, expect, it } from "vitest";

const __dirname = path.dirname(url.fileURLToPath(import.meta.url));
const SCRIPT_PATH = path.resolve(
  __dirname,
  "..",
  "..",
  "scripts",
  "docker-make.sh",
);

describe("docker-make.sh Windows bundle", () => {
  const text = fs.readFileSync(SCRIPT_PATH, "utf-8");

  it("copies npm.cmd into $NODE_DIR", () => {
    expect(text).toMatch(
      /cp\s+"\/tmp\/node-\$VERSION-win-\$ARCH\/npm\.cmd"\s+"\$NODE_DIR\/"/,
    );
  });

  it("copies npx.cmd into $NODE_DIR", () => {
    expect(text).toMatch(
      /cp\s+"\/tmp\/node-\$VERSION-win-\$ARCH\/npx\.cmd"\s+"\$NODE_DIR\/"/,
    );
  });

  it("still copies node.exe and node_modules (sanity)", () => {
    expect(text).toMatch(
      /cp\s+"\/tmp\/node-\$VERSION-win-\$ARCH\/node\.exe"\s+"\$NODE_DIR\/"/,
    );
    expect(text).toMatch(
      /cp\s+-r\s+"\/tmp\/node-\$VERSION-win-\$ARCH\/node_modules"\s+"\$NODE_DIR\/"/,
    );
  });
});

/**
 * Canonical node_modules layout (change: slim-windows-install-file-count, E9):
 * the Docker cross-build must ship the same final layout as bundle-server.mjs —
 * workspace source once under node_modules, empty `workspaces`, pruned. It runs the
 * shared helper AFTER its own symlink materialization (which still needs the
 * `packages/<dir>` link targets).
 */
describe("docker-make.sh canonical layout", () => {
  const text = fs.readFileSync(SCRIPT_PATH, "utf-8");

  it("calls the shared prune helper with --finalize after the symlink materialization", () => {
    const materialized = text.indexOf("Replaced symlink");
    const finalize = text.search(/node\s+"\/build\/\$ELECTRON_DIR\/scripts\/lib\/prune-bundle\.mjs"\s+--finalize/);
    expect(materialized).toBeGreaterThan(-1);
    expect(finalize).toBeGreaterThan(materialized);
  });

  it("does not leave a second hand-rolled prune behind", () => {
    expect(text).not.toMatch(/find\s+node_modules[^\n]*-name\s+['"]?\*\.d\.ts/);
  });

  it("finalizes before the Windows/Linux branches consume the tree", () => {
    const finalize = text.indexOf("prune-bundle.mjs");
    expect(finalize).toBeGreaterThan(-1);
    expect(finalize).toBeLessThan(text.indexOf('if [ "$PLATFORM" = "linux" ]; then\n  cd "$ELECTRON_DIR"'));
  });
});

/**
 * The local build scripts ship the agent CLI tools for an explicit target and check
 * them before and after packaging (change: bundle-agent-cli-tools, E12).
 */
describe("agent CLI tools in the build scripts", () => {
  const read = (name: string) => fs.readFileSync(path.resolve(__dirname, "../../scripts", name), "utf-8");
  /** Calls of a script, with continuation lines joined. */
  const calls = (text: string, script: string) =>
    text
      .replace(/\\\n\s*/g, "")
      .split("\n")
      .filter((l) => /^\s*node /.test(l) && l.includes(script));

  it.each([
    // checks: one on resources/tools, then one per packaged platform
    ["docker-make.sh", '--platform "$PLATFORM" --arch "$ARCH"', 3],
    ["build-installer.sh", '--platform "$HOST_PLATFORM" --arch "$target_arch"', 4],
    ["build-windows-zip.sh", '--platform win32 --arch "$ARCH"', 2],
  ])("%s downloads once and checks with an explicit target", (name, target, checks) => {
    const text = read(name);
    const downloads = calls(text, "download-cli-tools.mjs");
    const asserts = calls(text, "assert-cli-tools.mjs");
    expect(downloads).toHaveLength(1);
    expect(downloads[0]).toContain(target);
    expect(asserts).toHaveLength(checks);
    for (const call of asserts) expect(call).toMatch(/--platform \S+ --arch \S+/);
    expect(asserts.slice(1).every((call) => /(packaged_dir|app_path|PACKAGED_DIR|out\/PI-Dashboard)/.test(call))).toBe(true);
  });

  it("build-installer.sh runs the download outside the freshness and non-Windows blocks", () => {
    // Only the function body encloses it: two spaces of indentation, after both blocks closed.
    expect(read("build-installer.sh")).toMatch(/\n {2}fi\n\n {2}cd "\$ELECTRON_DIR"\n(\n {2}#[^\n]*(\n {2}#[^\n]*)*)?\n {2}node scripts\/download-cli-tools\.mjs/);
  });
});
