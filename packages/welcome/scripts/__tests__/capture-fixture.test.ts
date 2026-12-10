// @vitest-environment node
/**
 * The fixture HOME of the capture builder (`capture/seed-welcome.mjs`): it is the docs-site seed plus welcome extras,
 * and must stay consistent with the manifest: the project the manifest's `{project}` routes open, and the plugins the
 * gated shots `require`. (The seed itself needs docker; its parts are tested where they live.)
 * See change: add-welcome-tutorial (task 5.4).
 * @structural-pin reads sibling packages' package.json / docs-site fixture manifest as data to check the cross-package contract.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DEFAULT_PROJECT } from "../../capture/capture-core";
import { FIXTURE_REPO, FIXTURE_SCRATCH, FIXTURE_WORKTREE, WELCOME_PLUGINS, welcomeExtraCommands } from "../../capture/seed-welcome.mjs";
import { SHOTS } from "../../capture/shots.manifest";

const packages = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");

function pluginIds(): Set<string> {
  const ids = new Set<string>();
  for (const pkg of readdirSync(packages)) {
    const file = path.join(packages, pkg, "package.json");
    if (!existsSync(file)) continue;
    const id = (JSON.parse(readFileSync(file, "utf8")) as { "pi-dashboard-plugin"?: { id?: string } })["pi-dashboard-plugin"]?.id;
    if (id) ids.add(id);
  }
  return ids;
}

describe("welcome fixture HOME", () => {
  it("the manifest's default project is the repo the docs seed re-creates", () => {
    expect(DEFAULT_PROJECT).toBe(FIXTURE_REPO);
    const docsManifest = JSON.parse(readFileSync(path.join(packages, "docs-site", "capture", "fixtures", "manifest.json"), "utf8")) as { cwd: string };
    expect(docsManifest.cwd).toBe(FIXTURE_REPO);
  });

  it("every plugin the harness enables is a real plugin id, and covers every gated shot", () => {
    const real = pluginIds();
    for (const id of WELCOME_PLUGINS) expect(real, id).toContain(id);
    for (const s of SHOTS.filter((x) => x.requires)) expect(WELCOME_PLUGINS, `${s.id} requires ${s.requires}`).toContain(s.requires);
  });

  it("extras are idempotent shell: worktree guarded by an existence check, scratch root via mkdir -p, all under /fixtures", () => {
    const cmds = welcomeExtraCommands();
    expect(cmds[0]).toContain(`[ -d ${FIXTURE_WORKTREE} ] ||`);
    expect(cmds.join("\n")).toContain(`mkdir -p ${FIXTURE_SCRATCH}`);
    for (const p of [FIXTURE_REPO, FIXTURE_WORKTREE, FIXTURE_SCRATCH]) expect(p.startsWith("/fixtures/")).toBe(true);
  });
});
