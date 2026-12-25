#!/usr/bin/env node
// One-off (test-plan #F1): load the generated BPMN and DMN-with-DRD packages in
// Chromium; assert watermark, shapes, decision table, DRD and a clean console.
//   node viewer-check.mjs <captureDir>     (a dir written by capture.mjs)
import { execFileSync, spawn } from 'node:child_process';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';

const REPO = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim();
const SERVE = join(REPO, 'packages/pi-forms-bpmn/.pi/skills/bpmn-package-explorer/scripts/serve.mjs');
const dir = resolve(process.argv[2]);
const servers = [];
const serve = (root) => new Promise((ok, fail) => {
  const p = spawn(process.execPath, [SERVE, root], { stdio: ['ignore', 'pipe', 'inherit'] });
  servers.push(p);
  p.stdout.once('data', (d) => ok(String(d).trim()));
  p.once('exit', (c) => fail(new Error(`serve exited ${c}`)));
});

let failed = 0;
const check = (name, ok, detail = '') => { console.log(`${ok ? 'ok  ' : 'FAIL'} ${name} ${detail}`); if (!ok) failed++; };

// Present, non-empty box, not hidden, and the topmost element at its own centre.
const watermark = (page, scope) => page.locator(`${scope} .bjs-powered-by`).first().evaluate((a) => {
  const r = a.getBoundingClientRect();
  const s = getComputedStyle(a);
  const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
  return { href: a.getAttribute('href'), shown: r.width > 0 && r.height > 0 && s.visibility === 'visible' && s.display !== 'none' && Number(s.opacity) > 0, uncovered: a.contains(top) };
}, undefined, { timeout: 10_000 }).catch((e) => ({ error: e.message.split('\n')[0] }));
const markOk = (m) => /bpmn\.io/.test(m.href ?? '') && m.shown && m.uncovered;

const browser = await chromium.launch();
try {
  const open = async (root) => {
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
    const errors = [];
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('response', (r) => { if (r.status() >= 400 && !r.url().endsWith('/favicon.ico')) errors.push(`${r.status()} ${r.url()}`); });
    page.on('requestfailed', (r) => errors.push(`failed ${r.url()}`));
    await page.route('**/favicon.ico', (r) => r.fulfill({ status: 204 }));
    await page.goto(await serve(root), { waitUntil: 'networkidle' });
    return { page, errors };
  };

  const bpmn = await open(join(dir, 'demo-render'));
  const shapes = await bpmn.page.locator('#canvas .djs-shape').count();
  check('bpmn shapes', shapes >= 7, `(${shapes})`);
  let m = await watermark(bpmn.page, '#canvas');
  check('bpmn watermark visible', markOk(m), JSON.stringify(m));
  await bpmn.page.screenshot({ path: join(dir, 'bpmn.png') });
  await bpmn.page.locator('#canvas [data-element-id="Rule_arazas"] .djs-hit').first().click();
  const rows = bpmn.page.locator('#panel .tjs-table tbody tr');
  await rows.first().waitFor({ timeout: 10_000 }).catch(() => {});
  check('dmn table in panel', (await rows.count()) >= 2, `(${await rows.count()} rows)`);
  await bpmn.page.waitForTimeout(500);
  m = await watermark(bpmn.page, '#panel');
  check('dmn panel watermark visible', markOk(m), JSON.stringify(m));
  await bpmn.page.screenshot({ path: join(dir, 'dmn-panel.png') });
  check('bpmn package: no console errors', !bpmn.errors.length, bpmn.errors.join(' | '));

  const drd = await open(join(dir, 'drd-render'));
  const ds = await drd.page.locator('.dmn-drd-container .djs-shape').count();
  const dc = await drd.page.locator('.dmn-drd-container .djs-connection').count();
  check('drd shapes + connections', ds >= 3 && dc >= 2, `(${ds}, ${dc})`);
  m = await watermark(drd.page, '#canvas');
  check('drd watermark visible', markOk(m), JSON.stringify(m));
  await drd.page.screenshot({ path: join(dir, 'drd.png') });
  await drd.page.locator('[data-container-id="Decision_discount"] .drill-down-overlay').click({ timeout: 10_000 }).catch((e) => check('drd drill-down', false, e.message.split('\n')[0]));
  const cells = drd.page.locator('.dmn-decision-table-container tbody tr');
  await cells.first().waitFor({ timeout: 10_000 }).catch(() => {});
  check('decision table from drd', (await cells.count()) >= 2, `(${await cells.count()} rows)`);
  await drd.page.screenshot({ path: join(dir, 'drd-table.png') });
  check('drd package: no console errors', !drd.errors.length, drd.errors.join(' | '));
} finally {
  await browser.close();
  for (const s of servers) { s.removeAllListeners('exit'); s.kill(); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll viewer checks passed.');
process.exit(failed ? 1 : 0);
