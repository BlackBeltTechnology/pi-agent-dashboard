/**
 * A-20 / A-25 / A-29-adjacent static checks (test-plan), group 3 — server `a`–`o` half. Reads the real tree
 * (source text only, nothing is executed):
 * - REWRITE rows: the rewritten blocking case holds no elapsed-time bound (`Date.now()` / `performance.now()`),
 *   and still asserts the outcome that tells its own timeout from an outer one (A-20 for git-worktree-lifecycle
 *   X4, A-25 for the rest).
 * - MOVE / MOVE+SPLIT / REWRITE+COPY rows: the bound literal is gone from the blocking file and present, unchanged,
 *   in the `*.budget.test.ts` sibling.
 * - No `LIVENESS_ALLOW` entry exists for a rewritten file (A-20).
 *
 * See change: migrate-budget-assertions (tasks 3.1, 3.3, 3.4, 3.5; design D1, D2, D3).
 */

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { REPO_ROOT } from '../check-budget-assertions.mjs';

const DIR = 'packages/server/src/__tests__/';
const read = (name) => {
  const p = join(REPO_ROOT, DIR, name);
  return existsSync(p) ? readFileSync(p, 'utf8') : null;
};

/** Source text of the `it(` case whose title contains `title`, up to the next sibling `it(`/`describe(`. */
function caseBody(src, title) {
  const at = src.indexOf(title);
  expect(at, `case "${title}" present`).toBeGreaterThan(-1);
  const rest = src.slice(at + title.length);
  const next = rest.search(/\n\s*(?:it|describe)(?:\.\w+)*\(/);
  return src.slice(at, next === -1 ? undefined : at + title.length + next);
}

/** [file, case title substring, regex the case must still match (the outcome that tells own vs outer timeout)] */
const REWRITES = [
  ['cli-login.test.ts', 'bounds the request', /seenSignal\?\.aborted/],
  ['credential-key-worker.test.ts', 'X3: a worker that exits silently', /keychain_unavailable/],
  ['custom-event-group-resolver.test.ts', 'a catastrophically-backtracking pattern completes', /exceeded 80ms; worker terminated/],
  ['custom-event-group-resolver.test.ts', 'a file of pathological patterns', /terminateCount\(\)/],
  ['file-digest-endpoint.test.ts', '404 for a FIFO, without blocking', /404/],
  ['file-digest-endpoint.test.ts', 'answers a prompt-eligible miss at once', /403/],
  ['file-digest-endpoint.test.ts', 'refuses a granted FIFO and a granted symlink', /403/],
  ['frame-policy-route.test.ts', 'an origin that stalls after connect', /undetermined/],
  ['gateway-tls-bridge.test.ts', 'X2 turning Accept bridges off', /tls-bridges-off/],
  ['git-worktree-lifecycle-routes.test.ts', 'X4: the whole-batch admission budget', /cwd-admission-unavailable/],
  ['grep.test.ts', '#X2: patterns rg rejects', /GrepTimeoutError/],
  ['grep.test.ts', '#X3: a worker entry that throws on start', /boom on start/],
  ['home-lock.test.ts', 'X8: a dead holder is reclaimed immediately', /staleMs: 60_000/],
  ['known-servers-routes.test.ts', 'X6 a hanging add challenge', /addSettled/],
  ['known-servers-routes.test.ts', 'an answer inside the timeout pins the identity', /expectStoredUnpinned/],
  ['model-proxy-parallel-isolation.test.ts', 'an upstream failure mid-stream ends that stream cleanly', /data: \[DONE\]/],
  ['openspec-dependencies-routes.test.ts', 'a symlinked dependencies.yaml is invalid', /symlink/],
  ['openspec-poll-worker.test.ts', 'X10 a throwing derivation still settles', /inFlight\(\)\)\.toBe\(0\)/],
  ['exit-barrier-stop.test.ts', 'with nothing pending, stop adds no meaningful delay', /timedOut: false/],
];

describe('A-20 / A-25: REWRITE rows hold no elapsed-time bound and keep the discriminating outcome', () => {
  it.each(REWRITES)('%s — %s', (file, title, outcome) => {
    const src = read(file);
    expect(src, `${file} exists`).not.toBeNull();
    const body = caseBody(src, title);
    expect(body).not.toMatch(/Date\.now\(\)|performance\.now\(\)/);
    expect(body).toMatch(outcome);
  });

  it('file-write-binary #X4: health is asserted by overlap (no 200 ms bound); the 4.9 s lower bound stays', () => {
    const body = caseBody(read('file-write-binary.test.ts'), '#X4 a hanging validator');
    expect(body).toMatch(/validatorSettled/);
    expect(body).not.toMatch(/toBeLessThan\(\s*200\s*\)/);
    expect(body).toMatch(/toBeGreaterThanOrEqual\(4900\)/);
  });

  it('directory-service-eventloop-turns 1.4 pre/post: no `Math.max(…ms) < 150`; pre and post are separate entries', () => {
    const body = caseBody(read('directory-service-eventloop-turns.test.ts'), '1.4 times pre/post as SEPARATE turns');
    expect(body).not.toMatch(/toBeLessThan\(\s*150\s*\)/);
    expect(body).toMatch(/dirPollPre/);
    expect(body).toMatch(/dirPollPost/);
  });

  it('git-worktree-lifecycle-routes (X4) and the rewritten files carry no LIVENESS_ALLOW entry', () => {
    const guard = readFileSync(join(REPO_ROOT, 'scripts/check-budget-assertions.mjs'), 'utf8');
    for (const file of ['git-worktree-lifecycle-routes.test.ts', 'home-lock.test.ts', 'grep.test.ts']) {
      expect(guard.includes(`${DIR}${file}`), `LIVENESS_ALLOW names ${file}`).toBe(false);
    }
  });
});

/** [blocking file, budget sibling, literal/regex gone from blocking, regex present in the budget sibling] */
const MOVES = [
  ['addons-folder.test.ts', 'addons-folder.budget.test.ts', /p95 < 300 ms/, /toBeLessThan\(300\)/],
  ['auth-redirect-base.test.ts', 'auth-redirect-base.budget.test.ts', /100_000/, /toBeLessThan\(1000\)/],
  ['browse-confinement-route.test.ts', 'browse-confinement-route.budget.test.ts', /p95 < 50 ms/, /toBeLessThan\(50\)/],
  ['browse-roots.test.ts', 'browse-roots.budget.test.ts', /p95 < 5 ms/, /toBeLessThan\(5\)/],
  ['browser-gateway-load.test.ts', 'browser-gateway-load.budget.test.ts', /5 \* 1024 \* 1024/, /5 \* 1024 \* 1024/],
  ['contention-performance.test.ts', 'contention-performance.budget.test.ts', /toBeLessThan\(5_000\)/, /toBeLessThan\(5_000\)/],
  ['cors.test.ts', 'cors.budget.test.ts', /keeps the steady-state read cheap/, /toBeLessThan\(50\)/],
  ['credential-key-deadline.test.ts', 'credential-key-deadline.budget.test.ts', /toBeLessThanOrEqual\(10_300\)/, /toBeLessThanOrEqual\(10_300\)/],
  ['credential-key-deadline.test.ts', 'credential-key-deadline.budget.test.ts', /toBeLessThanOrEqual\(9800\)/, /toBeLessThanOrEqual\(9800\)/],
  ['csp.test.ts', 'csp.budget.test.ts', /WP6/, /on - off\)\.toBeLessThan\(1\)/],
  ['csp-report-sink-socket.test.ts', 'csp-report-sink-socket.budget.test.ts', /toBeLessThan\(8_000\)/, /toBeLessThan\(8_000\)/],
  ['directory-service-eventloop-turns.test.ts', 'directory-service-eventloop-turns.budget.test.ts', /4\.2 a no-op tick/, /4\.2 a no-op tick/],
  ['directory-service-readiness.test.ts', 'directory-service-readiness.budget.test.ts', /toBeLessThan\(50\)/, /toBeLessThan\(50\)/],
  ['directory-service-status-all-stat.test.ts', 'directory-service-status-all.budget.test.ts', /runStatusAllTicks\(cwd, true\)/, /#P1 worker mode/],
  ['dispatch-reload-rollout.test.ts', 'dispatch-reload-rollout.budget.test.ts', /toBeLessThan\(5000\)/, /toBeLessThan\(5000\)/],
  ['dup-cookie-perf.test.ts', 'dup-cookie-perf.budget.test.ts', /1\.2/, /b95 \* 1\.2/],
  ['event-wiring-push.test.ts', 'event-wiring-push.budget.test.ts', /toBeLessThan\(10\)/, /toBeLessThan\(10\)/],
  ['file-digest-endpoint.test.ts', 'file-digest-endpoint.budget.test.ts', /toBeLessThan\(100\)/, /toBeLessThan\(100\)/],
  ['file-raw-render-endpoints.test.ts', 'file-raw-render-endpoints.budget.test.ts', /15 MB \.eml/, /toBeLessThan\(5000\)/],
  ['git-operations.test.ts', 'git-operations.budget.test.ts', /SP4/, /40 \* Math\.max/],
  ['git-worktree.test.ts', 'git-worktree.budget.test.ts', /composite \* 2/, /composite \* 2/],
  ['grep.test.ts', 'grep.budget.test.ts', /toBeLessThan\(1500\)/, /toBeLessThan\(1500\)/],
  ['health-client-build.test.ts', 'health-client-build.budget.test.ts', /medianMs/, /toBeLessThan\(1\)/],
  ['host-project-trust.test.ts', 'host-project-trust.budget.test.ts', /toBeLessThanOrEqual\(250\)/, /toBeLessThanOrEqual\(250\)/],
  ['known-servers-routes.test.ts', 'known-servers-routes.budget.test.ts', /100 \+ 80 \+ 250/, /100 \+ 80 \+ 250/],
  ['live-capability-origin.test.ts', 'live-capability-origin.budget.test.ts', /small \* 1\.2/, /small \* 1\.2/],
  ['live-preview-probe-flood.test.ts', 'live-preview-probe-flood.budget.test.ts', /idleP95 \* 20/, /idleP95 \* 20/],
  ['live-static-proxy.test.ts', 'live-static-proxy.budget.test.ts', /peakRss/, /peakRss/],
  ['memory-event-store.test.ts', 'memory-event-store.budget.test.ts', /P3: the resident completeness scan/, /P3: the resident completeness scan/],
  ['openspec-change-watcher-fs.test.ts', 'openspec-change-watcher-fs.budget.test.ts', /fires onChange within 1s when tasks\.md is written/, /waitFor\(\(\) => calls\.length >= 1, 1000\)/],
  ['openspec-poll-worker-dependencies.test.ts', 'openspec-poll-worker-dependencies.budget.test.ts', /toBeLessThan\(20\)/, /toBeLessThan\(20\)/],
  ['operate-required.test.ts', 'operate-required.budget.test.ts', /toBeLessThanOrEqual\(1000\)/, /toBeLessThanOrEqual\(1000\)/],
];

describe('MOVE / MOVE+SPLIT / REWRITE+COPY: the bound leaves the blocking file and reappears unchanged in the budget sibling', () => {
  it.each(MOVES)('%s → %s', (blocking, budget, gone, kept) => {
    const b = read(blocking);
    const s = read(budget);
    expect(b, `${blocking} exists`).not.toBeNull();
    expect(s, `${budget} exists`).not.toBeNull();
    expect(b).not.toMatch(gone);
    expect(s).toMatch(kept);
  });

  it.each(['addons-routes', 'addons-toggle-routes'])('%s.perf.test.ts is renamed whole to %s.budget.test.ts', (name) => {
    expect(read(`${name}.perf.test.ts`)).toBeNull();
    expect(read(`${name}.budget.test.ts`)).toMatch(/p95/);
  });

  it('directory-service-status-all-budget.test.ts (collected by the blocking lane) no longer exists', () => {
    expect(read('directory-service-status-all-budget.test.ts')).toBeNull();
  });

  it('no `*.budget.test.ts` of this half carries an env gate of its own', () => {
    for (const [, budget] of MOVES) {
      expect(read(budget)).not.toMatch(/(?:skipIf|runIf)\(\s*(?:!?\s*)?process\.env\./);
    }
  });
});
