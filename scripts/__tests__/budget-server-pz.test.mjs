/**
 * A-17 / A-22 (test-plan), group 3 (server `p`–`z` half): the `PI_BENCH` benchmarks drop their opt-in
 * gate on the move, and a spec-stated bound gets a timed copy in the budget lane.
 *
 * Reads the real tree (source text only, nothing is executed):
 * - A-17: `route-admission.budget.test.ts` / `provider-auth-fallback.budget.test.ts` hold no
 *   `skipIf(process.env.PI_BENCH`; `PI_BENCH_LIST_ALL` (a sizing variable) stays; the `.bench.test.ts`
 *   originals are gone.
 * - A-22: `plugin-ws-route.test.ts` asserts the 1001 close codes with no elapsed bound; its budget
 *   sibling holds the unchanged `1000` bound.
 *
 * See change: migrate-budget-assertions (tasks 3.2, 3.5; design D2, D8).
 */

import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
const REPO_ROOT = resolve(import.meta.dirname, '../..');

const DIR = 'packages/server/src/__tests__/';
const read = (rel) => (existsSync(join(REPO_ROOT, rel)) ? readFileSync(join(REPO_ROOT, rel), 'utf8') : null);

describe('A-17: PI_BENCH is not a gate; the moved benchmarks drop it', () => {
  const BENCH_FILES = ['route-admission', 'provider-auth-fallback'];

  it.each(BENCH_FILES)('%s.budget.test.ts exists with no PI_BENCH skip gate', (name) => {
    const src = read(`${DIR}${name}.budget.test.ts`);
    expect(src, `${name}.budget.test.ts exists`).not.toBeNull();
    expect(src).not.toMatch(/skipIf\(\s*process\.env\.PI_BENCH\b(?!_)/);
    expect(src).not.toMatch(/runIf\(\s*process\.env\.PI_BENCH\b(?!_)/);
  });

  it('route-admission.budget.test.ts still reads the PI_BENCH_LIST_ALL sizing variable', () => {
    expect(read(`${DIR}route-admission.budget.test.ts`)).toContain('PI_BENCH_LIST_ALL');
  });

  it.each(BENCH_FILES)('the %s.bench.test.ts original is gone', (name) => {
    expect(existsSync(join(REPO_ROOT, `${DIR}${name}.bench.test.ts`))).toBe(false);
  });
});

describe('A-22: plugin-ws-route close 1001 (B-srv-89) is a blocking outcome with a timed budget copy', () => {
  const BLOCKING = `${DIR}plugin-ws-route.test.ts`;
  const BUDGET = `${DIR}plugin-ws-route.budget.test.ts`;
  const TITLE = 'closes open sockets with 1001 within 1 s and 404s later upgrades';

  const caseBody = (src, title) => {
    const at = src.indexOf(title);
    expect(at, `case "${title}" present`).toBeGreaterThan(-1);
    const next = src.indexOf('\n  it(', at + title.length);
    return src.slice(at, next === -1 ? undefined : next);
  };

  it('the blocking case asserts 1001 for both sockets and holds no elapsed bound', () => {
    const body = caseBody(read(BLOCKING), TITLE);
    expect(body).toMatch(/extClosed[\s\S]*1001/);
    expect(body).toMatch(/cdpClosed[\s\S]*1001/);
    expect(body).not.toMatch(/startedAt/);
    expect(body).not.toMatch(/Date\.now\(\)|performance\.now\(\)/);
  });

  it('the budget sibling holds the copy with the 1 s bound unchanged', () => {
    const src = read(BUDGET);
    expect(src, `${BUDGET} exists`).not.toBeNull();
    const body = caseBody(src, TITLE);
    expect(body).toMatch(/startedAt/);
    expect(body).toMatch(/toBeLessThan\(\s*1_?000\s*\)/);
    expect(body).toMatch(/1001/);
  });
});

/** [file, case title substring] — group 3 `p`–`z` REWRITE rows (A-25): the case holds no elapsed-time upper bound (a lower bound stays). */
const PZ_REWRITES = [
  ['plugin-credential-store.test.ts', 'X4: contention waits for a short hold and rejects ELOCKED'],
  ['plugin-credential-store.test.ts', 'a write with no key available is refused before the store lock is taken'],
  ['plugin-local-request.test.ts', 'dials the loopback literal with ONE proof'],
  ['preview-path-lookup-forwarding.test.ts', 'T.X16 (c) an upstream that never answers the WS upgrade'],
  ['preview-pool-upstream-stall.test.ts', 'a client abort never wedges the listener'],
  ['provider-probe.test.ts', 'stalled upstream: probe waits out timeoutMs'],
  ['terminal-ownership.test.ts', 'CodeRabbit: a live terminal_added decides all owner sockets concurrently'],
  ['provider-auth-status.env.test.ts', 'X6: a hanging check is bounded; others still answer'],
  ['session-load-worker.test.ts', 'X9 a throwing pooled task settles the outer promise'],
  ['tunnel-readiness.test.ts', 'X9: one hung provider does not delay or blank the other three'],
];

describe('A-25 (p–z half): REWRITE cases hold no elapsed-time upper bound', () => {
  const body = (src, title) => {
    const at = src.indexOf(title);
    expect(at, `case "${title}" present`).toBeGreaterThan(-1);
    const rest = src.slice(at + title.length);
    const next = rest.search(/\n\s*(?:it|describe)(?:\.\w+)*\(/);
    return src.slice(at, next === -1 ? undefined : at + title.length + next);
  };

  it.each(PZ_REWRITES)('%s — %s', (file, title) => {
    const src = read(`${DIR}${file}`);
    expect(src, `${file} exists`).not.toBeNull();
    const text = body(src, title);
    // a lower bound on a clock reading ("it waited its own window") is not a budget; an upper bound is
    if (/Date\.now\(\)|performance\.now\(\)/.test(text)) expect(text).not.toMatch(/\.toBeLessThan(?:OrEqual)?\(/);
  });
});
