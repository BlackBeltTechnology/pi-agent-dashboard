#!/usr/bin/env node
// One-off (design D4): capture everything the "no behaviour change" claim rests
// on. Run once before and once after the re-vendor, then `diff -r` the dirs.
//   node capture.mjs <outDir>
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const REPO = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim();
const SKILL = join(REPO, 'packages/pi-forms-bpmn/.pi/skills/bpmn-package-explorer');
const out = resolve(process.argv[2]);
rmSync(out, { recursive: true, force: true });
for (const d of ['layout', 'roundtrip']) mkdirSync(join(out, d), { recursive: true });

const { parse, layout, xmlHasDI, BpmnModdle } = await import(pathToFileURL(join(SKILL, 'scripts/pipeline.mjs')));
const roundtrip = async (xml) => {
  const { rootElement, warnings } = await parse(xml);
  const r = await new BpmnModdle().toXML(rootElement, { format: true });
  return `${r.xml}\n<!-- import warnings: ${JSON.stringify(warnings.map((w) => w.message))} -->\n`;
};

// Namespace-heavy input: redeclared prefixes, extension elements, characters that need escaping.
const NS_HEAVY = `<?xml version="1.0" encoding="UTF-8"?>
<b:definitions xmlns:b="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:v="http://vendor/a" id="D" targetNamespace="http://t" v:x="1 &lt; 2 &amp; &quot;q&quot;">
  <b:process id="P"><b:extensionElements><v:p a="&#10;x"><v:c xmlns:v="http://vendor/b" k="1">t &lt; u &amp; w</v:c></v:p></b:extensionElements>
    <b:task id="T" name="A &amp; &quot;B&quot; &lt;C&gt; &#39;d&#39;"><b:documentation><![CDATA[a < b && c]]></b:documentation></b:task>
  </b:process></b:definitions>`;

for (const sub of ['measured', 'provisional', 'geometry', 'nesting']) {
  for (const f of readdirSync(join(SKILL, 'fixtures', sub)).filter((x) => x.endsWith('.bpmn')).sort()) {
    const xml = readFileSync(join(SKILL, 'fixtures', sub, f), 'utf8');
    if (!xmlHasDI(xml)) writeFileSync(join(out, 'layout', `${sub}-${f}`), await layout(xml));
    writeFileSync(join(out, 'roundtrip', `${sub}-${f}`), await roundtrip(xml));
  }
}
const orError = (xml) => roundtrip(xml).catch((e) => `ERROR ${e.message}\n`);
writeFileSync(join(out, 'roundtrip', 'ns-redeclared.bpmn'), await orError(NS_HEAVY)); // <v:c> rebinds prefix v
writeFileSync(join(out, 'roundtrip', 'ns-heavy.bpmn'), await orError(NS_HEAVY.replaceAll('v:c', 'w:c').replace('xmlns:v="http://vendor/b"', 'xmlns:w="http://vendor/b"')));

const run = spawnSync(process.execPath, [join(SKILL, 'scripts/fixtures.mjs')], { encoding: 'utf8' });
writeFileSync(join(out, 'fixtures.txt'), `${run.stdout}--- stderr\n${run.stderr}--- exit ${run.status}\n`);

const demo = join(out, 'demo');
execFileSync(process.execPath, [join(SKILL, 'scripts/demo.mjs'), demo]);
execFileSync(process.execPath, [join(SKILL, 'scripts/generate-cli.mjs'), demo, join(out, 'demo-render')]);
execFileSync(process.execPath, [join(SKILL, 'scripts/view-cli.mjs'), join(SKILL, 'fixtures/dmn/drd.dmn'), join(out, 'drd-render')]);
const yaml = await import(pathToFileURL(join(SKILL, 'assets/lib/yaml.mjs')));
writeFileSync(join(out, 'package.roundtrip.yaml'), yaml.stringify(yaml.parse(readFileSync(join(demo, 'package.yaml'), 'utf8'))));
console.log(`captured ${readdirSync(join(out, 'layout')).length} layouts, ${readdirSync(join(out, 'roundtrip')).length} round-trips → ${out}`);
