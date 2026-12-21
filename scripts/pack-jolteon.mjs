#!/usr/bin/env node

// Cross-OS helper for .github/workflows/jolteon-runtime.yml.
// See change: add-sculta-modelling (design D6, task 4.1).
//
//   node scripts/pack-jolteon.mjs check-sha
//       env UPSTREAM_SHA must be a full lowercase 40-hex commit; exit 1 otherwise.
//   node scripts/pack-jolteon.mjs pack --src <upstream> --target <triple> \
//        --platform <p> --arch <a> --notices <THIRD-PARTY-LICENSES.html> --out <dir>
//       env UPSTREAM_SHA; version = <crate version>-g<sha7>. Writes
//       jolteon-<version>-<platform>-<arch>.tar.gz + .sha512. Members at the
//       archive root: jolteon (jolteon.exe on win32), LICENSE, OFL.txt (only when upstream ships a font licence),
//       THIRD-PARTY-LICENSES.html (the allowlist scripts/pin-companion.mjs expects).
//   node scripts/pack-jolteon.mjs verify --dir <dir>
//       Re-hashes every archive against its .sha512, requires exactly one per
//       RUNTIME_ASSET_TARGETS pair and one shared version; appends `version=`
//       and `tag=` to $GITHUB_OUTPUT.
//
// The tar writer is built in (ustar + zlib): no system `tar`, identical output
// on every runner, and the executable keeps mode 0755 even when packed on Windows.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import zlib from "node:zlib";
import { RUNTIME_ASSET_TARGETS } from "./lib/runtime-release.mjs";

export const SHA_RE = /^[0-9a-f]{40}$/;
export const VERSION_RE = /^[0-9]+\.[0-9]+\.[0-9]+(-[0-9A-Za-z.]+)?-g[0-9a-f]{7}$/;

/** @param {string | undefined} sha */
export function checkSha(sha) {
  if (typeof sha !== "string" || !SHA_RE.test(sha)) {
    throw new Error(`upstream_sha must be a full 40-hex lowercase commit SHA (got ${JSON.stringify(sha ?? "")})`);
  }
  return sha;
}

/** Crate version from `[workspace.package]` (preferred) or `[package]`. */
function crateVersion(cargoToml) {
  let section = "";
  const found = {};
  for (const raw of cargoToml.split(/\r?\n/)) {
    const line = raw.replace(/\s+#.*$/, "").trim();
    const head = /^\[([^\]]+)\]$/.exec(line);
    if (head) {
      section = head[1].trim();
      continue;
    }
    const m = /^version\s*=\s*"([^"]*)"$/.exec(line);
    if (m && (section === "workspace.package" || section === "package") && !(section in found)) found[section] = m[1];
  }
  const v = found["workspace.package"] ?? found.package;
  if (!v) throw new Error("Cargo.toml has no [workspace.package] or [package] version");
  return v;
}

/** `<crate version>-g<sha7>`; never contains `+` (GitHub rewrites it in asset names). */
export function deriveVersion(cargoToml, sha) {
  const version = `${crateVersion(cargoToml)}-g${checkSha(sha).slice(0, 7)}`;
  if (!VERSION_RE.test(version)) throw new Error(`derived version ${JSON.stringify(version)} does not match ${VERSION_RE}`);
  return version;
}

export function releaseTag(version) {
  if (!VERSION_RE.test(version)) throw new Error(`version ${JSON.stringify(version)} does not match ${VERSION_RE}`);
  return `jolteon-runtime-${version}`;
}

export function assetName(version, platform, arch) {
  return `jolteon-${version}-${platform}-${arch}.tar.gz`;
}

const SKIP_DIRS = new Set([".git", "target", "node_modules"]);

/**
 * Upstream font licence: an `OFL*` file anywhere, or a licence file under a `fonts` dir; `undefined` when
 * upstream ships no font (Jolteon `211fdc4` has none — OpenMono appears only in README images).
 */
function findFontLicence(src) {
  const hits = [];
  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: recursive dir walk with skip list and two name rules.
  const walk = (dir, rel) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) walk(path.join(dir, e.name), r);
      } else if (e.isFile()) {
        const inFonts = r.split("/").slice(0, -1).some((s) => /^fonts?$/i.test(s));
        if (/^OFL([-_.]|$)/i.test(e.name) || (inFonts && /licen[cs]e/i.test(e.name))) hits.push(r);
      }
    }
  };
  walk(src, "");
  hits.sort();
  return hits.length ? path.join(src, ...hits[0].split("/")) : undefined;
}

// ── ustar writer ────────────────────────────────────────────────────────────

function octal(n, width) {
  return `${n.toString(8).padStart(width - 1, "0")}\0`;
}

function tarHeader(name, size, mode, mtime) {
  if (Buffer.byteLength(name) > 100) throw new Error(`tar member name too long: ${name}`);
  const h = Buffer.alloc(512, 0);
  h.write(name, 0, 100, "utf8");
  h.write(octal(mode, 8), 100, 8, "ascii");
  h.write(octal(0, 8), 108, 8, "ascii"); // uid
  h.write(octal(0, 8), 116, 8, "ascii"); // gid
  h.write(octal(size, 12), 124, 12, "ascii");
  h.write(octal(mtime, 12), 136, 12, "ascii");
  h.write("        ", 148, 8, "ascii"); // checksum placeholder
  h.write("0", 156, 1, "ascii"); // regular file
  h.write("ustar\0", 257, 6, "ascii");
  h.write("00", 263, 2, "ascii");
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148, 8, "ascii");
  return h;
}

/** @param {{ name: string, data: Buffer, mode: number }[]} entries */
export function tarGz(entries, mtime = 0) {
  const parts = [];
  for (const e of entries) {
    parts.push(tarHeader(e.name, e.data.length, e.mode, mtime), e.data);
    const pad = (512 - (e.data.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad, 0));
  }
  parts.push(Buffer.alloc(1024, 0));
  return zlib.gzipSync(Buffer.concat(parts), { level: 9 });
}

const sha512Hex = (buf) => createHash("sha512").update(buf).digest("hex");

/**
 * @param {{ src: string, target: string, platform: string, arch: string, notices: string, out: string, version: string }} o
 */
export function pack(o) {
  if (!VERSION_RE.test(o.version)) throw new Error(`version ${JSON.stringify(o.version)} does not match ${VERSION_RE}`);
  const exe = o.platform === "win32" ? "jolteon.exe" : "jolteon";
  const binary = path.join(o.src, "target", o.target, "release", exe);
  const licence = path.join(o.src, "LICENSE");
  for (const f of [binary, licence, o.notices]) if (!fs.existsSync(f)) throw new Error(`missing ${f}`);
  const ofl = findFontLicence(o.src);
  const mtime = Number.parseInt(process.env.SOURCE_DATE_EPOCH ?? "0", 10) || 0;
  const gz = tarGz(
    [
      { name: exe, data: fs.readFileSync(binary), mode: 0o755 },
      { name: "LICENSE", data: fs.readFileSync(licence), mode: 0o644 },
      ...(ofl ? [{ name: "OFL.txt", data: fs.readFileSync(ofl), mode: 0o644 }] : []),
      { name: "THIRD-PARTY-LICENSES.html", data: fs.readFileSync(o.notices), mode: 0o644 },
    ],
    mtime,
  );
  fs.mkdirSync(o.out, { recursive: true });
  const name = assetName(o.version, o.platform, o.arch);
  const archive = path.join(o.out, name);
  const checksum = `${archive}.sha512`;
  fs.writeFileSync(archive, gz);
  fs.writeFileSync(checksum, `${sha512Hex(gz)}  ${name}\n`);
  return { archive, checksum };
}

/** Re-hash every archive in `dir` against its `.sha512`; one archive per target, one version. */
export function verifyDir(dir, targets = RUNTIME_ASSET_TARGETS) {
  const names = fs.readdirSync(dir);
  const versions = new Set();
  const files = [];
  for (const { platform, arch } of targets) {
    const suffix = `-${platform}-${arch}.tar.gz`;
    const matches = names.filter((n) => n.startsWith("jolteon-") && n.endsWith(suffix));
    if (matches.length !== 1) throw new Error(`${platform}-${arch}: expected exactly one jolteon-*${suffix} in ${dir}, found ${matches.length}`);
    const name = matches[0];
    const version = name.slice("jolteon-".length, -suffix.length);
    if (!VERSION_RE.test(version)) throw new Error(`${platform}-${arch}: ${name} carries invalid version ${JSON.stringify(version)}`);
    const sumFile = path.join(dir, `${name}.sha512`);
    if (!fs.existsSync(sumFile)) throw new Error(`${platform}-${arch}: missing ${name}.sha512`);
    const want = fs.readFileSync(sumFile, "utf8").trim().split(/\s+/)[0];
    const got = sha512Hex(fs.readFileSync(path.join(dir, name)));
    if (want !== got) throw new Error(`${platform}-${arch}: ${name} does not match its .sha512`);
    versions.add(version);
    files.push(name, `${name}.sha512`);
  }
  if (versions.size !== 1) throw new Error(`archives disagree on the version: ${[...versions].join(", ")}`);
  const [version] = versions;
  return { version, tag: releaseTag(version), files };
}

// ── CLI ─────────────────────────────────────────────────────────────────────

function flags(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z-]+)$/.exec(argv[i]);
    if (!m || i + 1 >= argv.length) throw new Error(`bad argument ${JSON.stringify(argv[i])}`);
    out[m[1]] = argv[++i];
  }
  return out;
}

function need(f, ...keys) {
  for (const k of keys) if (!f[k]) throw new Error(`missing --${k}`);
  return f;
}

function main(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === "check-sha") {
    checkSha(process.env.UPSTREAM_SHA);
    process.stdout.write("upstream_sha ok\n");
    return;
  }
  if (cmd === "pack") {
    const f = need(flags(rest), "src", "target", "platform", "arch", "notices", "out");
    const version = deriveVersion(fs.readFileSync(path.join(f.src, "Cargo.toml"), "utf8"), process.env.UPSTREAM_SHA);
    const { archive } = pack({ ...f, version });
    process.stdout.write(`packed ${archive}\n`);
    return;
  }
  if (cmd === "verify") {
    const f = need(flags(rest), "dir");
    const { version, tag, files } = verifyDir(f.dir);
    process.stdout.write(`verified ${files.length / 2} archives, version ${version}\n`);
    if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `version=${version}\ntag=${tag}\n`);
    return;
  }
  throw new Error("usage: node scripts/pack-jolteon.mjs <check-sha | pack --src --target --platform --arch --notices --out | verify --dir>");
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    main(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`::error::${e.message}\n`);
    process.exit(1);
  }
}
