#!/usr/bin/env node
// Print the pi-blender companion-runtime pin (`CompanionPin`) for one runtime version, as TypeScript.
//
//   node scripts/pin-companion.mjs <sculta|jolteon> <version>
//
// Downloads every asset of the runtime, hashes it (sha512, computed by us), lists its tar members,
// asserts the member count stays ≤ MAX_ENTRIES (read from packages/blender/src/tar.ts), checks every
// `required` file is matched by the allowlist, and prints the pin to stdout (diagnostics to stderr).
// Commit the output by hand to packages/blender/src/<runtime>/pin.ts.
//
// See change: add-sculta-modelling (design D5, D6, task 1.3).
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";

const TAR_TS = new URL("../packages/blender/src/tar.ts", import.meta.url);
const MAX_ENTRIES = Number(/export const MAX_ENTRIES = (\d+);/.exec(readFileSync(TAR_TS, "utf8"))?.[1]);
if (!Number.isSafeInteger(MAX_ENTRIES)) throw new Error("cannot read MAX_ENTRIES from packages/blender/src/tar.ts");

const SCULTA_RELEASE = "https://github.com/wrong-nebula/sculta/releases/download";
const NATIVE_SCULTA = { allowlist: ["sculta", "sculta-mcp", "LICENSE"], executables: ["sculta", "sculta-mcp"], required: ["sculta", "sculta-mcp"] };

/** Per-runtime asset layout: the facts the pin script cannot discover from the archives themselves. */
const RUNTIMES = {
  sculta: {
    licence: "GPL-3.0-or-later",
    licenceUrl: (v) => `https://github.com/wrong-nebula/sculta/blob/v${v}/LICENSE`,
    assets: (v) => ({
      "darwin-arm64": { url: `${SCULTA_RELEASE}/v${v}/sculta-macos-aarch64.tar.gz`, ...NATIVE_SCULTA },
      "darwin-x64": { url: `${SCULTA_RELEASE}/v${v}/sculta-macos-x86_64.tar.gz`, ...NATIVE_SCULTA },
      "linux-x64": { url: `${SCULTA_RELEASE}/v${v}/sculta-linux-x86_64-musl.tar.gz`, ...NATIVE_SCULTA },
      "linux-arm64": { url: `${SCULTA_RELEASE}/v${v}/sculta-linux-aarch64-musl.tar.gz`, ...NATIVE_SCULTA },
      wasm: {
        url: `https://registry.npmjs.org/sculta-3d/-/sculta-3d-${v}.tgz`,
        strip: "package/",
        allowlist: ["package/bin/*.mjs", "package/lib/**", "package/wasm/sculta.wasm", "package/package.json", "package/LICENSE"],
        executables: [],
        required: ["bin/sculta.mjs", "bin/sculta-mcp.mjs", "wasm/sculta.wasm", "package.json"],
        entries: { sculta: "bin/sculta.mjs", "sculta-mcp": "bin/sculta-mcp.mjs" },
      },
    }),
  },
  jolteon: {
    licence: "MIT",
    licenceUrl: () => "https://github.com/wrong-nebula/jolteon/blob/211fdc43be42782a6597f5432a77b14f6e5b5b29/LICENSE",
    assets: (v) => {
      const base = `https://github.com/BlackBeltTechnology/pi-agent-dashboard/releases/download/jolteon-runtime-${v}`;
      const native = (target, exe) => ({
        url: `${base}/jolteon-${v}-${target}.tar.gz`,
        allowlist: [exe, "LICENSE", "OFL.txt", "THIRD-PARTY-LICENSES.html"],
        executables: [exe],
        required: [exe],
      });
      return {
        "darwin-arm64": native("darwin-arm64", "jolteon"),
        "darwin-x64": native("darwin-x64", "jolteon"),
        "linux-x64": native("linux-x64", "jolteon"),
        "linux-arm64": native("linux-arm64", "jolteon"),
        "win32-x64": native("win32-x64", "jolteon.exe"),
      };
    },
  },
};

/** Same glob dialect as packages/blender/src/companion/pin.ts `matchGlob`: `**` any, `*` no `/`. */
function globRe(glob) {
  let re = "";
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === "*" && glob[i + 1] === "*") {
      re += ".*";
      i++;
    } else if (c === "*") re += "[^/]*";
    else re += c.replace(/[.+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${re}$`);
}

/** Minimal ustar/PAX/GNU member lister over a gunzipped buffer (regular files only in `files`). */
// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: one tar header walk (ustar, PAX and GNU long-name records).
function listMembers(tgz) {
  const tar = gunzipSync(tgz);
  const files = [];
  let entries = 0;
  let longName;
  for (let off = 0; off + 512 <= tar.length; ) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a, b) => h.subarray(a, b).toString("latin1").replace(/\0.*$/s, "");
    const size = Number.parseInt(str(124, 136).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const data = tar.subarray(off + 512, off + 512 + size);
    const prefix = str(345, 500);
    let name = longName ?? (prefix ? `${prefix}/${str(0, 100)}` : str(0, 100));
    longName = undefined;
    off += 512 + Math.ceil(size / 512) * 512;
    if (type === "L") {
      longName = data.toString("utf8").replace(/\0.*$/s, "");
      continue;
    }
    if (type === "x") {
      const m = /\d+ path=([^\n]*)\n/.exec(data.toString("utf8"));
      if (m) longName = m[1];
      continue;
    }
    if (type === "g" || type === "K") continue;
    entries++;
    name = name.replace(/^\.\//, "").replace(/\/$/, "");
    if (type === "0" || type === "7") files.push({ name, size });
    else if (type !== "5") throw new Error(`member ${name} has tar type ${type}; the pin would be refused at provision time`);
  }
  return { entries, files };
}

async function pinAsset(key, spec) {
  process.stderr.write(`[pin-companion] ${key}: GET ${spec.url}\n`);
  const res = await fetch(spec.url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${spec.url}: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  const { entries, files } = listMembers(buf);
  if (entries > MAX_ENTRIES) throw new Error(`${key}: ${entries} members exceed MAX_ENTRIES ${MAX_ENTRIES}`);
  const globs = spec.allowlist.map(globRe);
  const kept = files.filter((f) => globs.some((g) => g.test(f.name)));
  const strip = spec.strip ?? "";
  const dest = new Set(kept.map((f) => f.name.slice(strip.length)));
  for (const r of spec.required) if (!dest.has(r)) throw new Error(`${key}: required file ${r} is not an allowlisted member`);
  process.stderr.write(`[pin-companion] ${key}: ${buf.length} B, ${entries} members, ${kept.length} allowlisted\n`);
  for (const f of files) process.stderr.write(`    ${dest.has(f.name.slice(strip.length)) && f.name.startsWith(strip) ? "+" : "-"} ${f.name} (${f.size})\n`);
  return {
    url: spec.url,
    bytes: buf.length,
    integrity: `sha512-${createHash("sha512").update(buf).digest("base64")}`,
    ...(spec.strip ? { strip: spec.strip } : {}),
    allowlist: spec.allowlist,
    executables: spec.executables,
    required: spec.required,
    ...(spec.entries ? { entries: spec.entries } : {}),
  };
}

const [runtime, version] = process.argv.slice(2);
const def = RUNTIMES[runtime];
if (!def || !version) {
  process.stderr.write("usage: node scripts/pin-companion.mjs <sculta|jolteon> <version>\n");
  process.exit(2);
}
const assets = {};
for (const [key, spec] of Object.entries(def.assets(version))) assets[key] = await pinAsset(key, spec);
const pin = { runtime, version, licence: def.licence, licenceUrl: def.licenceUrl(version), assets };
const NAME = `${runtime.toUpperCase()}_PIN`;
process.stdout.write(
  `/**\n * Pinned ${runtime} ${version} (generated by \`node scripts/pin-companion.mjs ${runtime} ${version}\`; do not edit by hand).\n *\n * See change: add-sculta-modelling (design D5).\n */\n` +
    `import type { CompanionPin } from "../companion/pin.js";\n\n` +
    `export const ${NAME}: CompanionPin = ${JSON.stringify(pin, null, 2)};\n`,
);
