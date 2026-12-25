#!/usr/bin/env node
// Maintenance / re-vendoring workflow for bpmn-package-explorer.
//
// Reproduces every vendored asset from PINNED inputs. It is NOT run at use
// time; it is run by a maintainer upgrading a bundle. The buildless contract
// governs *use* time (generate + render need no install, no bundler, no
// network); this script is the vendoring-time build that produces the
// self-contained Node module.
//
// Contract:
//   * Browser bundles (bpmn-js, dmn-js) are copied verbatim from the published
//     packages; the Node closure and the YAML parser are bundled with the repo's
//     own esbuild into self-contained ESM modules.
//   * EVERY vendored file is hash-recorded in HASHES.files, and every bundled
//     input package by its registry tarball integrity in HASHES.nodeInputs.
//     assets/VENDORED.md repeats both; verify fails on any disagreement.
//   * After re-vendoring, scripts/fixtures.mjs MUST be run and its result
//     recorded before the change is accepted (upstream drift detector).
//
// Usage:  node scripts/vendor.mjs            # verify current vendored hashes
//         node scripts/vendor.mjs --rebuild  # re-install pinned inputs + rebuild
//
// A --rebuild needs npm, network and this repo's node_modules; plain verify is
// offline. --rebuild does NOT verify: it prints the new hashes, which you copy
// into HASHES and assets/VENDORED.md before running verify.

import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILL = dirname(dirname(fileURLToPath(import.meta.url)));
const ASSETS = join(SKILL, 'assets');
const REPO = resolve(SKILL, '../../../../..');
// Wholly owned by this script: cleared on --rebuild, no unrecorded file allowed.
const VENDORED_DIRS = ['bpmn-js', 'dmn-js', 'lib'];
const LICENCE = 'assets/LICENSE.bpmn-io.txt';

// ─── PINS ─── exact versions, never a range. Mirrors assets/VENDORED.md.
export const PINS = {
  browser: {
    'bpmn-js': '18.33.1',
    'dmn-js': '18.2.0',
  },
  node: {
    'bpmn-auto-layout': '1.3.0',
    'bpmn-moddle': '10.4.0',
    moddle: '8.2.1',
    'moddle-xml': '13.0.0',
    'min-dash': '5.1.0',
    saxen: '11.2.0',
    yaml: '2.9.1',
  },
  esbuild: '0.28.2',
  nodeFloor: '20.12', // strictest engines.node in the closure (saxen)
};

// Recorded at vendoring time; `--rebuild` prints this object.
//   files:      sha256 of every vendored file.
//   nodeInputs: registry `dist.integrity` (whole tarball) of each package bundled
//               into assets/lib. A dist/index.js hash is not enough: yaml 2.9.0
//               and 2.9.1 share theirs.
export const HASHES = {
  files: {
    'assets/LICENSE.bpmn-io.txt':
      '5788cf8bd61481776cee1c943595525499a1355c045e9244f92e6c8092c06770',
    'assets/bpmn-js/bpmn-font/css/bpmn-codes.css':
      '00293dc5f1c4e54b6a2becfcd13040a4845d8d46c0988105b91332d9b07f2cac',
    'assets/bpmn-js/bpmn-font/css/bpmn-embedded.css':
      '57156c34a85b34c117167308fc7968f52d2beb809359d042c277982cd7bad10b',
    'assets/bpmn-js/bpmn-font/css/bpmn.css':
      'fc426b4a5586e4b99149fa3232afc03302cb1d44cb307b7bae7e6c62e59d8016',
    'assets/bpmn-js/bpmn-font/font/bpmn.eot':
      '3c6a141e80cda5dfc973e1fffc97359af45bb0bee5f9649e0326adc115cca48d',
    'assets/bpmn-js/bpmn-font/font/bpmn.svg':
      '7ceeb3c3934d47d9c42a2848372533c367c9d651af7a8ccf23f39727f2c897f7',
    'assets/bpmn-js/bpmn-font/font/bpmn.ttf':
      'dc0ed1bbe9a4ec02aefc12d63948caa3896f61928c676bf3724ad13b3ed4a8be',
    'assets/bpmn-js/bpmn-font/font/bpmn.woff':
      '47230fa23929798dd5ec8b4a59bf23f96024804572b36c7db4888af6723d7e76',
    'assets/bpmn-js/bpmn-font/font/bpmn.woff2':
      '3cb77a7fa2461bb23b2e1af4cc70133fe1e3377ca73ff827394439b6b9335848',
    'assets/bpmn-js/bpmn-navigated-viewer.production.min.js':
      '906638724912858a3cca33ba81c6243dece74d7be136dad5685e626ada618d75',
    'assets/bpmn-js/bpmn.css':
      'a1add5dca479c779a54adda507f26796f4d61a5ae15f6cc14a1b017ff65b4015',
    'assets/bpmn-js/diagram-js.css':
      '73f990dcd6cd2ed696aa63a3c73822a97f0ea69a221d76ebe6cf24b01111df21',
    'assets/dmn-js/diagram-js.css':
      '73f990dcd6cd2ed696aa63a3c73822a97f0ea69a221d76ebe6cf24b01111df21',
    'assets/dmn-js/dmn-font/css/dmn-codes.css':
      'b5a1518d99a9d629d54b151259f47adbead889d1e1e26007e01ef1e7a230cd70',
    'assets/dmn-js/dmn-font/css/dmn-embedded.css':
      '9f35ba1852525f3964862295f1ef260aeb78f1481d316ba93ade78ea0c966670',
    'assets/dmn-js/dmn-font/css/dmn.css':
      '1555026bbb6870e10846802d7f554ee92764e98278f829c02f2f85572555f5e4',
    'assets/dmn-js/dmn-font/font/dmn.eot':
      'c1f0fd50668fccdd65d74a9ca6aa2fc34bd18a0682b825c846abb72f8ade26c3',
    'assets/dmn-js/dmn-font/font/dmn.svg':
      '4bd3a7546d27598054171a664a0717d23d2cc1dcf34f0d2ce5f28d1f712aa7fa',
    'assets/dmn-js/dmn-font/font/dmn.ttf':
      'd643dc8a9e1edf4646162dd63d176590333a6e7de07a9671d22a05bcab8f44fd',
    'assets/dmn-js/dmn-font/font/dmn.woff':
      '570559b1145053b8257fd35843ea9fda7fdf9a7bd12e55507786fbb12b3a6651',
    'assets/dmn-js/dmn-font/font/dmn.woff2':
      '1d2c61e9f4002cdbe8846a3dd2feabff276c04485a8d1e8d429cd919a6199b55',
    'assets/dmn-js/dmn-js-decision-table.css':
      '0e27c8c67b1fab81d5c360c3cd4c4d602065d1e1eab01f8f44934ab36e8a8537',
    'assets/dmn-js/dmn-js-drd.css':
      '19b3cd5a58bee9869e49a6d641ad86ce57b585a10acae78eb0e1f7855418e01b',
    'assets/dmn-js/dmn-js-literal-expression.css':
      '919489fc282661a35c975ea119c5e8a560fa1f0fd04d7b522a1dd7c896c051ae',
    'assets/dmn-js/dmn-js-shared.css':
      'a795acd75e1a6ecfb9d929883fe4193c303b2b3e9cc237a36523522212763940',
    'assets/dmn-js/dmn-viewer.production.min.js':
      '12c720525c273cead938a7678fc06e10f91c93b059ac05f4c0f56cbbbfe6a31f',
    'assets/lib/bpmn-pipeline.mjs':
      'c74773624ab9594b9d571a24cb479b66a0eb1161a4226158d7e6c328a4f457dc',
    'assets/lib/yaml.mjs':
      '54559b5c2a47cd7eccf8c7d5391caecfdaf5ab79b094c49460fe981f6515228f',
  },
  nodeInputs: {
    'bpmn-auto-layout':
      'sha512-ufjMy1MaaZxkQF7f2wY6EL6TnRMSFr/r9eBhp0QvS41UHXW77aQVt65+dn2MmVMlHdyvZyOMNYXO2qYpgX6bQA==',
    'bpmn-moddle':
      'sha512-tzNDPw+jYhu2MzE0/vjgYim2OhXiA8S9Mg5zLnaxhphqFFefygwzpftPk8QQ5DgXz1uAIGepDrKb/EB9lAM0gg==',
    'moddle':
      'sha512-20qzO/ZpMGO9j9gdQgXk9bfGxb9wA3JKnGth/21YZKODLrZE4RW/uVMIL5pTskYm34Z61DucBEPkq93qByNsBQ==',
    'moddle-xml':
      'sha512-gUXOyPiPYvq1XdYzuA/CgHVQDYHTCMjJvfmTBBRN36tEd0yp2GMVMDn1KxyqHGqYmB4EQeHZoSG6r+Pe6gOcvw==',
    'min-dash':
      'sha512-HAvN6XzmCQj+js43G9sJRRw8kj/7DvoxN7qhoIN9Xo5ZN1NMljtpyKs/NunXmw0QSWwlgZzNv6tLeEa4xaZ0tg==',
    'saxen':
      'sha512-2bG564AAJcm/3vyZC0Uhs/mACrH+4AHMaKHKAB2M5xMqomUZa27FQ7MYaQGFKVcJk/MVzSEQ34A8QZWW+eiWEw==',
    'yaml':
      'sha512-3NxN8+78OdzbT7C/WjGsyfPAtJaN3FNDsWxv7Y7mcDsT/oOmgW8BpyQQFFBnvZE3j9Y2Sdz1ULFLezL7Eb2yFw==',
  },
};

export function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

/** Every vendored file on disk, as sorted skill-relative POSIX paths. */
function vendoredFiles() {
  return VENDORED_DIRS.map((d) => join(ASSETS, d))
    .filter(existsSync)
    .flatMap((d) => readdirSync(d, { recursive: true, withFileTypes: true }))
    .filter((e) => !e.isDirectory())
    .map((e) => relative(SKILL, join(e.parentPath, e.name)).replaceAll('\\', '/'))
    .concat(existsSync(join(SKILL, LICENCE)) ? [LICENCE] : [])
    .sort();
}

/** Disk vs HASHES.files, both directions. */
function checkFiles(onDisk) {
  const failures = [];
  for (const [rel, expected] of Object.entries(HASHES.files)) {
    if (!onDisk.includes(rel)) { failures.push(`${rel}: missing`); continue; }
    const got = sha256(join(SKILL, rel));
    if (got === expected) console.log(`OK   ${rel}`);
    else failures.push(`${rel}: expected ${expected}, got ${got}`);
  }
  const unrecorded = onDisk.filter((rel) => !(rel in HASHES.files));
  return [...failures, ...unrecorded.map((rel) => `${rel}: not recorded in HASHES.files`)];
}

/** PINS.node vs HASHES.nodeInputs, both directions. */
function checkNodeInputs() {
  const pinned = Object.keys(PINS.node);
  const recorded = Object.keys(HASHES.nodeInputs);
  return [
    ...pinned.filter((pkg) => !recorded.includes(pkg)).map((pkg) => `${pkg}: no integrity recorded in HASHES.nodeInputs`),
    ...recorded.filter((pkg) => !pinned.includes(pkg)).map((pkg) => `${pkg}: in HASHES.nodeInputs but not pinned`),
  ];
}

/** VENDORED.md must name every pin and every recorded hash, on the right row, and no other file. */
function checkManifest() {
  const path = join(ASSETS, 'VENDORED.md');
  if (!existsSync(path)) return ['assets/VENDORED.md: missing'];
  const manifest = readFileSync(path, 'utf8');
  const lines = manifest.split('\n');
  const pins = Object.entries({ ...PINS.browser, ...PINS.node });
  const required = [
    ...pins.map(([pkg, version]) => [`version of ${pkg}`, `| \`${pkg}\` | ${version} |`]),
    ['esbuild version', `esbuild@${PINS.esbuild}`],
    ['node floor', `Minimum host Node version: \`${PINS.nodeFloor}\``],
    ...Object.entries(HASHES.files).map(([rel, hash]) => [`hash of ${rel}`, `| \`${rel}\` | \`${hash}\` |`]),
  ];
  const hasIntegrity = ([pkg, integrity]) =>
    lines.some((l) => l.startsWith(`| \`${pkg}\` |`) && l.includes(`\`${integrity}\``));
  const fileRows = [...manifest.matchAll(/^\| `([^`]+)` \| `[0-9a-f]{64}` \|$/gm)].map((m) => m[1]);
  return [
    ...required.filter(([, text]) => !manifest.includes(text)).map(([what, text]) => `VENDORED.md: ${what} (expected \`${text}\`)`),
    ...Object.entries(HASHES.nodeInputs).filter((e) => !hasIntegrity(e)).map(([pkg, i]) => `VENDORED.md: integrity of ${pkg} (expected \`${i}\`)`),
    ...fileRows.filter((rel) => !(rel in HASHES.files)).map((rel) => `VENDORED.md: row for ${rel}, which is not in HASHES.files`),
  ];
}

function verify() {
  const onDisk = vendoredFiles();
  const failures = [...checkFiles(onDisk), ...checkNodeInputs(), ...checkManifest()];
  if (failures.length) {
    for (const f of failures) console.error(`FAIL ${f}`);
    console.error(`\n${failures.length} vendoring check(s) failed`);
    process.exit(1);
  }
  console.log(`\nAll ${onDisk.length} vendored files match HASHES and assets/VENDORED.md.`);
}

function rebuild() {
  // The repo's own esbuild: no network fetch, no install script (design D6).
  const esbuild = join(REPO, 'node_modules/.bin/esbuild');
  const found = execFileSync(esbuild, ['--version'], { encoding: 'utf8' }).trim();
  if (found !== PINS.esbuild) throw new Error(`repo esbuild is ${found}, PINS.esbuild is ${PINS.esbuild}`);

  const tmp = realpathSync(mkdtempSync(join(tmpdir(), 'bpmn-vendor.')));
  try {
    rebuildIn(tmp, esbuild);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/** Install, bundle and copy, using `tmp` as the npm workspace. */
function rebuildIn(tmp, esbuild) {
  const spec = Object.entries({ ...PINS.browser, ...PINS.node }).map(([n, v]) => `${n}@${v}`);
  writeFileSync(join(tmp, 'package.json'), '{ "private": true }\n');
  execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--save-exact', ...spec], { cwd: tmp, stdio: 'inherit' });

  // Bundle and stage in the workspace first, so a failure leaves the assets untouched.
  const bundle = (name, source, ...extra) => {
    writeFileSync(join(tmp, `${name}.entry.mjs`), source);
    execFileSync(esbuild, [`${name}.entry.mjs`, '--bundle', '--format=esm', '--platform=node', `--target=node${PINS.nodeFloor}`,
      '--legal-comments=none', `--outfile=${name}`, `--metafile=${name}.meta.json`, ...extra], { cwd: tmp, stdio: 'inherit' });
    // Every bundled input must come from a pinned package, not a nested or unpinned copy.
    for (const input of Object.keys(JSON.parse(readFileSync(join(tmp, `${name}.meta.json`), 'utf8')).inputs)) {
      const pinned = Object.keys(PINS.node).some((pkg) => input.startsWith(`node_modules/${pkg}/`));
      if (input !== `${name}.entry.mjs` && !pinned) throw new Error(`${name} bundles an unpinned input: ${input}`);
    }
  };
  bundle('bpmn-pipeline.mjs', "export { layoutProcess } from 'bpmn-auto-layout';\nexport { BpmnModdle } from 'bpmn-moddle';\n");
  // createRequire banner so the CJS closure's require('process') resolves under ESM
  bundle('yaml.mjs', "export { parse, parseDocument, Document, stringify } from 'yaml';\n",
    '--banner:js=import { createRequire as __cr } from "module"; const require = __cr(import.meta.url);');

  const stage = join(tmp, 'stage');
  const copy = (from, to) => cpSync(join(tmp, 'node_modules', from), join(stage, to), { recursive: true });
  copy('bpmn-js/dist/bpmn-navigated-viewer.production.min.js', 'bpmn-js/bpmn-navigated-viewer.production.min.js');
  copy('bpmn-js/dist/assets/diagram-js.css', 'bpmn-js/diagram-js.css');
  copy('bpmn-js/dist/assets/bpmn-js.css', 'bpmn-js/bpmn.css');
  copy('bpmn-js/dist/assets/bpmn-font', 'bpmn-js/bpmn-font');
  copy('dmn-js/dist/dmn-viewer.production.min.js', 'dmn-js/dmn-viewer.production.min.js');
  for (const css of ['diagram-js.css', 'dmn-js-shared.css', 'dmn-js-drd.css',
    'dmn-js-decision-table.css', 'dmn-js-literal-expression.css']) {
    copy(`dmn-js/dist/assets/${css}`, `dmn-js/${css}`);
  }
  copy('dmn-js/dist/assets/dmn-font', 'dmn-js/dmn-font');
  for (const lib of ['bpmn-pipeline.mjs', 'yaml.mjs']) cpSync(join(tmp, lib), join(stage, 'lib', lib));
  // Replace whole dirs, so files dropped upstream do not linger.
  for (const d of VENDORED_DIRS) {
    rmSync(join(ASSETS, d), { recursive: true, force: true });
    cpSync(join(stage, d), join(ASSETS, d), { recursive: true });
  }

  const lock = JSON.parse(readFileSync(join(tmp, 'package-lock.json'), 'utf8')).packages;
  const nodeInputs = Object.fromEntries(Object.keys(PINS.node).map((pkg) => [pkg, lock[`node_modules/${pkg}`].integrity]));
  for (const [pkg, integrity] of Object.entries(nodeInputs)) {
    if (HASHES.nodeInputs[pkg] !== integrity) console.log(`MISMATCH ${pkg}: recorded ${HASHES.nodeInputs[pkg]}, installed ${integrity}`);
  }
  const files = Object.fromEntries(vendoredFiles().map((rel) => [rel, sha256(join(SKILL, rel))]));
  console.log(`\nHASHES = ${JSON.stringify({ files, nodeInputs }, null, 2)}`);
  console.log('\nRebuild complete, NOT verified. Copy the values above into HASHES and assets/VENDORED.md,');
  console.log('run node scripts/vendor.mjs, then node scripts/fixtures.mjs (record the outcome before accepting).');
}

if (process.argv.includes('--rebuild')) rebuild();
else verify();
