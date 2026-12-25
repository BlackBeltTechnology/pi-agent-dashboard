// Vendoring self-tests: `node scripts/vendor.mjs` must notice any drift between
// the vendored bytes, HASHES and assets/VENDORED.md. Every variant runs against
// a throwaway copy of the skill, never the real assets.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { t } from './harness.mjs';

const SKILL = dirname(dirname(fileURLToPath(import.meta.url)));

/** Copy the skill's assets + vendor.mjs, apply `mutate(copyDir)`, run verify. */
function verifyCopy(mutate = () => {}) {
  const dir = mkdtempSync(join(tmpdir(), 'bpmn-vendor-'));
  try {
    cpSync(join(SKILL, 'assets'), join(dir, 'assets'), { recursive: true });
    cpSync(join(SKILL, 'scripts/vendor.mjs'), join(dir, 'scripts/vendor.mjs'));
    mutate(dir);
    const r = spawnSync(process.execPath, [join(dir, 'scripts/vendor.mjs')], { encoding: 'utf8' });
    return { status: r.status, out: r.stdout + r.stderr };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
/** Replace every `from` in VENDORED.md, asserting it was there to replace. */
function editManifest(dir, from, to) {
  const p = join(dir, 'assets/VENDORED.md');
  const before = readFileSync(p, 'utf8');
  assert.ok(before.includes(from), `fixture drift: VENDORED.md has no "${from}"`);
  writeFileSync(p, before.replaceAll(from, to));
}
function assertFails(r, named) {
  assert.equal(r.status, 1, r.out);
  assert.match(r.out, new RegExp(`FAIL .*${named.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`));
}
const versionOf = (pkg) =>
  readFileSync(join(SKILL, 'assets/VENDORED.md'), 'utf8').match(new RegExp(`\\| \`${pkg}\` \\| ([\\d.]+) \\|`))[1];

await t('vendor: intact assets verify', () => {
  const r = verifyCopy();
  assert.equal(r.status, 0, r.out);
});
await t('vendor: one flipped CSS byte fails, naming the file', () => {
  assertFails(verifyCopy((dir) => {
    const p = join(dir, 'assets/bpmn-js/diagram-js.css');
    const b = readFileSync(p);
    b[10] ^= 1;
    writeFileSync(p, b);
  }), 'assets/bpmn-js/diagram-js.css');
});
await t('vendor: a flipped byte in a Node bundle fails', () => {
  assertFails(verifyCopy((dir) => {
    const p = join(dir, 'assets/lib/yaml.mjs');
    writeFileSync(p, `${readFileSync(p, 'utf8')}\n`);
  }), 'assets/lib/yaml.mjs');
});
await t('vendor: a removed font fails, naming the file', () => {
  assertFails(verifyCopy((dir) => rmSync(join(dir, 'assets/dmn-js/dmn-font/font/dmn.woff2'))), 'assets/dmn-js/dmn-font/font/dmn.woff2');
});
await t('vendor: an unrecorded extra file fails, naming the file', () => {
  assertFails(verifyCopy((dir) => writeFileSync(join(dir, 'assets/bpmn-js/stray.css'), 'x')), 'assets/bpmn-js/stray.css');
});
await t('vendor: an edited VENDORED.md hash fails, naming the entry', () => {
  assertFails(verifyCopy((dir) => {
    const hash = readFileSync(join(dir, 'assets/VENDORED.md'), 'utf8').match(/`assets\/bpmn-js\/bpmn\.css` \| `([0-9a-f]{64})`/)[1];
    editManifest(dir, hash, `${hash[0] === '0' ? '1' : '0'}${hash.slice(1)}`);
  }), 'assets/bpmn-js/bpmn.css');
});
await t('vendor: an edited VENDORED.md integrity fails, naming the package', () => {
  assertFails(verifyCopy((dir) => editManifest(dir, 'sha512-', 'sha512-x')), 'saxen');
});
await t('vendor: a pinned version missing from VENDORED.md fails, naming the package', () => {
  for (const pkg of ['dmn-js', 'yaml']) {
    assertFails(verifyCopy((dir) => editManifest(dir, `| \`${pkg}\` | ${versionOf(pkg)} |`, `| \`${pkg}\` | 0.0.0 |`)), pkg);
  }
});
await t('vendor: a leftover VENDORED.md file row fails, naming the file', () => {
  assertFails(verifyCopy((dir) => editManifest(dir, '## Licences', `| \`assets/lib/gone.mjs\` | \`${'0'.repeat(64)}\` |\n\n## Licences`)), 'assets/lib/gone.mjs');
});
await t('vendor: a stale HASHES.nodeInputs entry fails, naming the package', () => {
  assertFails(verifyCopy((dir) => {
    const p = join(dir, 'scripts/vendor.mjs');
    writeFileSync(p, readFileSync(p, 'utf8').replace('  nodeInputs: {\n', "  nodeInputs: {\n    'dropped-pkg': 'sha512-x',\n"));
  }), 'dropped-pkg: in HASHES.nodeInputs but not pinned');
});
await t('vendor: a missing VENDORED.md fails without a stack trace', () => {
  const r = verifyCopy((dir) => rmSync(join(dir, 'assets/VENDORED.md')));
  assertFails(r, 'VENDORED.md');
  assert.doesNotMatch(r.out, /ENOENT/);
});
