/** Global setup: tests that start `bin/tix.mjs` need a build no older than the sources. */
import { execFileSync } from "node:child_process"; // ban:child_process-ok (test setup: runs the package's build script)
import { existsSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";

const packages = fileURLToPath(new URL("../../", import.meta.url));

function newest(directory: string): number {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && !e.parentPath.includes("__tests__"));
  return Math.max(...files.map((e) => statSync(`${e.parentPath}/${e.name}`).mtimeMs));
}

export default function setup(): void {
  for (const [name, entry] of [
    ["tix-api", "dist/api/index.js"],
    ["tix", "dist/cli/main.js"],
  ]) {
    const root = `${packages}${name}`;
    if (existsSync(`${root}/${entry}`) && newest(`${root}/dist`) >= newest(`${root}/src`)) continue;
    execFileSync(process.execPath, ["../../scripts/tsc7.mjs", "-p", "tsconfig.build.json"], { cwd: root, stdio: "inherit" });
  }
}
