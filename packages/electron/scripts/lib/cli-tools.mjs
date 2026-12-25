/**
 * Shared facts about the bundled agent CLI tools (rg, fd, jq, uv, uvx): the pin
 * file, the folder layout and the target architecture. Used by
 * download-cli-tools.mjs and assert-cli-tools.mjs.
 *
 * Layout of `resources/tools/` (only `bin/` goes on a session's PATH):
 *   bin/<exe>                        the executables
 *   licenses/<tool>/<file>           upstream licence texts
 *   manifest.json                    pins + SHA-256 of every file as produced
 *
 * See change: bundle-agent-cli-tools (design D2, D4, D5).
 */
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPTS_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const PINS_FILE = path.join(SCRIPTS_DIR, "_cli-tools.json");
export const TOOLS_DIR = path.resolve(SCRIPTS_DIR, "..", "resources", "tools");

export function readPins(file = PINS_FILE) {
  return JSON.parse(readFileSync(file, "utf8")).tools;
}

/**
 * Same order as download-git-windows.mjs: GIT_TARGET_ARCH is the installer's real
 * architecture; npm_config_target_arch stays x64 on the Windows arm64 leg, whose
 * server runs emulated.
 */
export function resolveToolsArch(env = process.env, hostArch = process.arch) {
  const raw = env.GIT_TARGET_ARCH || env.npm_config_target_arch || env.TARGET_ARCH || hostArch;
  return raw === "arm64" || raw === "aarch64" ? "arm64" : "x64";
}

export function executableNames(tool, platform) {
  return tool.executables.map((name) => (platform === "win32" ? `${name}.exe` : name));
}

/** Files the tools folder must hold, relative and with `/`. */
export function executablePaths(tool, platform) {
  return executableNames(tool, platform).map((name) => `bin/${name}`);
}

export function licensePaths(id, tool) {
  return tool.licenses.map((l) => `licenses/${id}/${l.file}`);
}

/** The part of manifest.json that follows from the pins alone. Throws when a target has no hash. */
export function pinnedManifest(pins, platform, arch) {
  const target = `${platform}-${arch}`;
  const tools = {};
  for (const [id, tool] of Object.entries(pins)) {
    const pin = tool.targets[target];
    if (!pin?.asset || !pin.sha256) throw new Error(`no pinned sha256 for ${id} on ${target} in _cli-tools.json`);
    tools[id] = {
      name: tool.name,
      version: tool.version,
      repository: tool.repository,
      license: tool.license,
      asset: pin.asset,
      sha256: pin.sha256,
      licenses: tool.licenses.map(({ file, sha256 }) => ({ file, sha256 })),
    };
  }
  return { platform, arch, tools };
}

/**
 * Refuse to package tools of another target: `electron-forge make --arch` run by hand
 * would otherwise ship whatever the last download left. No folder is fine here.
 */
export function assertToolsTarget(platform, arch, toolsDir = TOOLS_DIR) {
  if (!existsSync(toolsDir)) return;
  const found = JSON.parse(readFileSync(path.join(toolsDir, "manifest.json"), "utf8"));
  if (found.platform === platform && found.arch === arch) return;
  throw new Error(
    `resources/tools holds ${found.platform}-${found.arch} tools, packaging ${platform}-${arch}: ` +
      `run node scripts/download-cli-tools.mjs --platform ${platform} --arch ${arch}`,
  );
}
