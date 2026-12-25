/** X2: both helper scripts work from every install layout, without Python. */
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { installLayouts, runSkillScript } from "@blackbelt-technology/pi-dashboard-shared/test-support/run-skill-script.js";
import { afterAll, describe, expect, it } from "vitest";

const PACKAGE_DIR = fileURLToPath(new URL("../..", import.meta.url));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "skill-scripts-launch-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const emptyBin = path.join(tmp, "bin");
fs.mkdirSync(emptyBin);
const env = { ...process.env, PATH: emptyBin };

function project(): string {
  const dir = fs.mkdtempSync(path.join(tmp, "project-"));
  fs.mkdirSync(path.join(dir, "openspec"));
  fs.writeFileSync(path.join(dir, "package.json"), "{}");
  fs.writeFileSync(path.join(dir, "a.ts"), "ctx.fork(1)");
  return dir;
}

const layouts = (name: string) => installLayouts(path.join(tmp, name), PACKAGE_DIR, `src/scripts/${name}.ts`);

describe("skill scripts launched from an install", () => {
  it.each(layouts("grep-tui-surface"))("grep-tui-surface %s", (_layout, script) => {
    const result = runSkillScript(script, [], { cwd: project(), env });
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout).callsites).toHaveLength(1);
  });

  it.each(layouts("register-workspace"))("register-workspace %s", (_layout, script) => {
    const result = runSkillScript(script, ["acme-plugin"], { cwd: project(), env });
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toBe("registered packages/acme-plugin\n");
  });
});
