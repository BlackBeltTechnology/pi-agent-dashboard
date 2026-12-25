/**
 * Download the pinned agent CLI tools (rg, fd, jq, uv + uvx) and their licence
 * texts into packages/electron/resources/tools/.
 *
 *   node download-cli-tools.mjs [--platform <p>] [--arch <a>]
 *
 * Every download is compared with its SHA-256 in _cli-tools.json before it is
 * unpacked. Work happens in a staging folder beside the target (same volume, so
 * the final rename works on Windows runners too); an earlier tools folder stays
 * untouched until everything succeeded. jq for macOS is built from its pinned
 * source because the upstream macOS files need macOS 14 (design D3).
 *
 * See change: bundle-agent-cli-tools (design D2-D5).
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  copyFileSync,
  createWriteStream,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import https from "node:https";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual, parseArgs } from "node:util";
import * as tar from "tar";
import yauzl from "yauzl";
import {
  executableNames,
  licensePaths,
  PINS_FILE,
  pinnedManifest,
  readPins,
  resolveToolsArch,
  TOOLS_DIR,
} from "./lib/cli-tools.mjs";
import { MACOS_FLOOR_MARKETING } from "./macos-floor.mjs";

/** Abort a stalled connection so the build fails loudly instead of hanging. */
const IDLE_TIMEOUT_MS = 60_000;
const MAX_REDIRECTS = 5;

const sha256 = (data) => createHash("sha256").update(data).digest("hex");

// ── Download ────────────────────────────────────────────────────────────────

/** https only; plain http is accepted for a loopback test server alone. */
function clientFor(url) {
  const { protocol, hostname } = new URL(url);
  if (protocol === "https:") return https;
  if (protocol === "http:" && hostname === "127.0.0.1") return http;
  throw new Error(`refusing to download over ${protocol} ${url}`);
}

function request(url, idleMs) {
  return new Promise((resolve, reject) => {
    const req = clientFor(url).get(url, { headers: { "User-Agent": "pi-dashboard-build" } }, resolve);
    req.on("error", reject);
    // Also covers a stall inside the body: the socket is shared with the response.
    req.setTimeout(idleMs, () => req.destroy(new Error(`no data for ${idleMs}ms`)));
  });
}

async function download(url, dest, idleMs) {
  try {
    let current = url;
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const res = await request(current, idleMs);
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        current = new URL(res.headers.location, current).href;
        continue;
      }
      if (res.statusCode !== 200) {
        res.resume();
        throw new Error(`HTTP ${res.statusCode}`);
      }
      await pipeline(res, createWriteStream(dest));
      return;
    }
    throw new Error("too many redirects");
  } catch (err) {
    throw new Error(`download failed: ${url}: ${err.message}`);
  }
}

async function fetchVerified(id, url, expected, dest, idleMs) {
  await download(url, dest, idleMs);
  const actual = sha256(readFileSync(dest));
  if (actual !== expected) {
    throw new Error(`checksum mismatch for ${id} (${url})\n    expected ${expected}\n    actual   ${actual}`);
  }
}

// ── Archives ────────────────────────────────────────────────────────────────

/** Throws when `target`, resolved from `from` inside the archive, leaves the archive root. */
function assertInside(archive, target, from = ".") {
  const normal = target.replaceAll("\\", "/");
  const joined = path.posix.normalize(path.posix.join(from, normal));
  if (normal.startsWith("/") || /^[a-z]:/i.test(normal) || joined === ".." || joined.startsWith("../")) {
    throw new Error(`unsafe entry in ${path.basename(archive)}: ${target} points outside the target folder`);
  }
}

/** Check every entry of a .tar.gz; return the contents of the regular files `pick` accepts. */
async function readTar(archive, pick) {
  const entries = [];
  const picked = new Map();
  await tar.t({
    file: archive,
    strict: true,
    onReadEntry: (entry) => {
      entries.push({ path: entry.path, type: entry.type, linkpath: entry.linkpath });
      if (entry.type !== "File" || !pick(entry.path)) return;
      const chunks = [];
      entry.on("data", (c) => chunks.push(c));
      entry.on("end", () => picked.set(entry.path, Buffer.concat(chunks)));
    },
  });
  for (const e of entries) {
    assertInside(archive, e.path);
    if (e.type === "SymbolicLink") assertInside(archive, e.linkpath, path.posix.dirname(e.path));
    if (e.type === "Link") assertInside(archive, e.linkpath);
  }
  return picked;
}

const S_IFMT = 0o170000;
const S_IFLNK = 0o120000;

/** Same contract as readTar for .zip. */
async function readZip(archive, pick) {
  const picked = new Map();
  const zip = await yauzl.openPromise(archive);
  try {
    // yauzl itself rejects absolute, drive-letter, backslash and `..` entry names.
    for await (const entry of zip.eachEntry()) {
      const isLink = ((entry.externalFileAttributes >>> 16) & S_IFMT) === S_IFLNK;
      if (!isLink && (entry.fileName.endsWith("/") || !pick(entry.fileName))) continue;
      const chunks = [];
      for await (const chunk of await zip.openReadStreamPromise(entry)) chunks.push(chunk);
      const data = Buffer.concat(chunks);
      if (isLink) assertInside(archive, data.toString("utf8"), path.posix.dirname(entry.fileName));
      else picked.set(entry.fileName, data);
    }
  } finally {
    zip.close();
  }
  return picked;
}

/** Contents of the named executables; they sit at the archive root or one folder down. */
async function readExecutables(archive, names) {
  const pick = (entry) => names.includes(path.posix.basename(entry)) && entry.split("/").length <= 2;
  const picked = await (archive.endsWith(".zip") ? readZip : readTar)(archive, pick);
  return names.map((name) => {
    const hits = [...picked].filter(([entry]) => path.posix.basename(entry) === name);
    if (hits.length !== 1) throw new Error(`${path.basename(archive)} holds ${hits.length} files named ${name}, expected 1`);
    return hits[0][1];
  });
}

// ── jq from source (macOS) ──────────────────────────────────────────────────

function assertCompiler(env) {
  if (spawnSync("cc", ["--version"], { env, stdio: "ignore" }).status !== 0) {
    throw new Error("jq for macOS is built from source and needs a C compiler: install the Xcode command line tools (xcode-select --install)");
  }
}

function runBuildStep(command, args, options) {
  const r = spawnSync(command, args, { ...options, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  if (r.status === 0) return;
  const tail = `${r.stdout ?? ""}${r.stderr ?? ""}`.trim().split("\n").slice(-20).join("\n");
  throw new Error(`building jq failed at '${command}': ${r.error?.message ?? `exit ${r.status}`}\n${tail}`);
}

/** Returns the path of the built `jq`. */
async function buildJq(archive, arch, dir, env) {
  await readTar(archive, () => false); // safety check of every entry
  mkdirSync(dir, { recursive: true });
  // docs/ holds the archive's only link and nothing the build needs.
  await tar.x({ file: archive, cwd: dir, strip: 1, strict: true, filter: (p) => p.split("/")[1] !== "docs" });
  const options = { cwd: dir, env: { ...env, MACOSX_DEPLOYMENT_TARGET: MACOS_FLOOR_MARKETING } };
  const [ccArch, host] = arch === "arm64" ? ["arm64", "aarch64"] : ["x86_64", "x86_64"];
  runBuildStep(
    "./configure",
    [
      `--host=${host}-apple-darwin`,
      "--disable-docs",
      "--disable-shared",
      "--enable-static",
      "--with-oniguruma=builtin",
      `CC=cc -arch ${ccArch}`,
    ],
    options,
  );
  // man_MANS= : the manual page is made from docs/, which was left out.
  runBuildStep("make", ["-j4", "man_MANS="], options);
  return path.join(dir, "jq");
}

// ── Tools folder ────────────────────────────────────────────────────────────

function hashFiles(root) {
  const files = {};
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    const file = path.join(entry.parentPath, entry.name);
    const rel = path.relative(root, file).replaceAll("\\", "/");
    if (rel !== "manifest.json") files[rel] = sha256(readFileSync(file));
  }
  return files;
}

/** True when `outDir` is what these pins produced and no file in it changed since. */
function isCurrent(outDir, pinned) {
  try {
    const { files, ...recorded } = JSON.parse(readFileSync(path.join(outDir, "manifest.json"), "utf8"));
    if (!isDeepStrictEqual(recorded, pinned) || !isDeepStrictEqual(files, hashFiles(outDir))) return false;
    const bin = path.join(outDir, "bin");
    return process.platform === "win32" || readdirSync(bin).every((f) => statSync(path.join(bin, f)).mode & 0o100);
  } catch {
    return false;
  }
}

/** A virus scanner can hold a freshly written .exe for a moment on Windows. */
async function rename(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      return renameSync(from, to);
    } catch (err) {
      if (process.platform !== "win32" || attempt === 10) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

async function swapIn(next, outDir, staging) {
  const previous = path.join(staging, "previous");
  const hadPrevious = existsSync(outDir);
  if (hadPrevious) await rename(outDir, previous);
  try {
    await rename(next, outDir);
  } catch (err) {
    if (hadPrevious) await rename(previous, outDir);
    throw err;
  }
}

/** @returns {Promise<"current"|"updated">} */
export async function downloadCliTools({
  platform,
  arch,
  outDir = TOOLS_DIR,
  pinsFile = PINS_FILE,
  idleMs = IDLE_TIMEOUT_MS,
  env = process.env,
}) {
  const pins = readPins(pinsFile);
  const target = `${platform}-${arch}`;
  const pinned = pinnedManifest(pins, platform, arch); // throws on a missing hash, before any request
  if (isCurrent(outDir, pinned)) return "current";
  if (Object.values(pins).some((tool) => tool.targets[target].source)) assertCompiler(env);

  mkdirSync(path.dirname(outDir), { recursive: true });
  const staging = mkdtempSync(path.join(path.dirname(outDir), ".tools-staging-"));
  try {
    const next = path.join(staging, "tools");
    mkdirSync(path.join(next, "bin"), { recursive: true });
    for (const [id, tool] of Object.entries(pins)) {
      const { asset, sha256: expected, source } = tool.targets[target];
      const url = `${tool.releaseUrl}/${asset}`;
      console.log(`  [cli-tools] ${tool.name} ${tool.version} ${target} ← ${url}`);
      const file = path.join(staging, asset);
      await fetchVerified(id, url, expected, file, idleMs);

      const names = executableNames(tool, platform);
      const dests = names.map((name) => path.join(next, "bin", name));
      if (source) {
        copyFileSync(await buildJq(file, arch, path.join(staging, "build"), env), dests[0]);
      } else if (/\.(tar\.gz|zip)$/.test(asset)) {
        const contents = await readExecutables(file, names);
        contents.forEach((data, i) => {
          writeFileSync(dests[i], data);
        });
      } else {
        copyFileSync(file, dests[0]);
      }
      for (const dest of dests) chmodSync(dest, 0o755);

      const licenses = licensePaths(id, tool);
      mkdirSync(path.join(next, "licenses", id), { recursive: true });
      for (const [i, license] of tool.licenses.entries()) {
        await fetchVerified(`${id} licence`, license.url, license.sha256, path.join(next, licenses[i]), idleMs);
      }
    }
    const manifest = { ...pinned, files: hashFiles(next) };
    writeFileSync(path.join(next, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
    await swapIn(next, outDir, staging);
    return "updated";
  } finally {
    rmSync(staging, { recursive: true, force: true, maxRetries: 5 });
  }
}

/** CLI entry. Returns the exit code; `overrides` are for tests. */
export async function main(argv, overrides = {}) {
  try {
    const { values } = parseArgs({ args: argv, options: { platform: { type: "string" }, arch: { type: "string" } } });
    const { platform = process.platform, arch = resolveToolsArch() } = values;
    const result = await downloadCliTools({ platform, arch, ...overrides });
    console.log(`  [cli-tools] ${platform}-${arch} ${result === "current" ? "already up to date" : "ready"}`);
    return 0;
  } catch (err) {
    console.error(`✗ [cli-tools] ${err.message}`);
    return 1;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
