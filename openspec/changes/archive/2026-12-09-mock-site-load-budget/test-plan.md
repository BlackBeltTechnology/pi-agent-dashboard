# Test Plan — mock-site-load-budget

Stage: design   Generated: 2026-12-09

Level note: the mock site's real-browser scenarios run in the package's own vitest + Playwright
fixture harness (`packages/mockup-loop/src/__tests__/mock-site-lifecycle-browser.test.ts`), which
matches the L1 glob; the docker L3 harness serves the dashboard, not the mock site.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| E1 | Only open mocks are imported | decision-table | L1 | automated | mocks `A` (no decision), `B` accepted, `C` rejected, `D` malformed `decision.json` | plugin `load("\0virtual:mock-site/mocks")` | output imports `A` and `D` only; `CLOSED` lists `B` and `C` with status/by/note |
| E2 | Only open mocks are imported | state-transition | L1 | automated | plugin watcher with open mock `A` | `decision.json` created, then deleted, in `A` | virtual module invalidated and `full-reload` sent on each event |
| E3 | Archived mocks are never watched | EP | L1 | automated | plugin `config()` result | read `server.watch.ignored` | contains patterns for `openspec/changes/archive` and below |
| E4 | Load budget per document | BVA | L1 | automated | injected measurement: one pane at 699, 700, 701 requests (ms 1,000) | `main("check", [id], cwd, deps)` | exit 0 for 699 and 700; exit 1 for 701 printing `<spec>: 701 requests > 700` |
| E5 | Load budget per document | BVA | L1 | automated | injected measurement: 2,999 / 3,000 / 3,001 ms (100 requests) | `main("check", …)` | exit 0, 0, 1; failing line names the ms |
| E6 | Mock options are not a build config (budget) | EP | L1 | automated | options `budget` = `{requests:500,ms:2000}`, absent, `{requests:"700"}`, `{requests:500}`, `{requests:0,ms:1}` | load options | 500/2000 used; default 700/3000; the last three throw an error naming `budget` |
| E7 | Load record / hash | decision-table | L1 | automated | `load.json` missing, `pass:false`, hash stale after editing `parts.tsx` in the mock dir, current + pass | `run(["accept", id], cwd)` | first three exit non-zero naming `mock-check <id>` and write no `decision.json`; last writes `accepted` |
| E8 | What the load record hash covers | EP | L1 | automated | passing mock dir copied unchanged to another mock root | `run(["accept", id], cwd)` | accepted (hash still matches) |
| E9 | What the load record hash covers | EP | L1 | automated | passing mock; edit only its `decision.json` / `load.json` time field | recompute hash | unchanged |
| E10 | Load record | fault-injection | L1 | automated | `load.json` is a symlink | `mock-check` write and `accept` read | write refused, accept exits non-zero, link target untouched |
| E11 | Headless commands refuse closed mocks | decision-table | L1 | automated | accepted mock `B` | `mock-check B`, `mock-thumbs B`, `mock-video B/1/proposed` | each exits non-zero naming `mock-decide reopen`; no `load.json`, no PNG, no video written |
| E12 | Agent decision CLI (existing refusals keep order) | decision-table | L1 | automated | 501-char note on a mock with passing `load.json`; unknown id | `run(["accept", …])` | note error / unknown-id error, nothing written |

### Performance

| id | requirement | technique | level | disposition | workload | metric + threshold | window |
|----|-------------|-----------|-------|-------------|----------|--------------------|--------|
| P1 | How a document is measured | threshold | L1 | automated | fixture site, mock with one phone frame (2 isolated panes) | page document count excludes the panes' requests; each pane measured separately; WebSocket not counted | one `mock-check` run |
| P2 | Load budget per document | threshold | L1 | automated | fixture mock with only inline panes | page document measured; `load.json` lists exactly one document | one run |
| P3 | Prism single-file entry | threshold | — | manual-only | this repo, open mocks, warm server, after groups 1–2 | per-pane requests recorded in `measurements.md`; > 700 or > 3 s stops before the gate | one run per open mock |

### Frontend-quirk

| id | requirement | technique | level | disposition | input | trigger | expected observable (invariant) |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------------------|
| F1 | Only open mocks are imported | state-convergence | L1 | automated | fixture site, open `A`, accepted `B` | load shell and `?pane=A/1/proposed` | no request URL ends in `B/mock.tsx` |
| F2 | Page-level accept and reject | state-transition | L1 | automated | page open on `#A` | `mock-decide reject A "why"` | tab reloads; shows `A` closed entry `rejected by agent` + note; `A/mock.tsx` not requested after reload |
| F3 | Page-level accept and reject | state-transition | L1 | automated | `B` accepted | `mock-decide reopen B` | tab reloads; `B` frames render |
| F4 | Reference links (closed mock) | EP | L1 | automated | `B` accepted | open `#B/1/proposed/2` | closed entry of `B` with reopen hint; no other mock's frames shown |
| F5 | Page-level accept and reject (empty states) | decision-table | L1 | automated | (a) no mocks, (b) all mocks decided | open shell | (a) "No mocks yet"; (b) "Nothing open", closed rows listed when `Show accepted / rejected` checked |
| F6 | Archived mocks are never watched | state-transition | L1 | automated | open `C` under `openspec/changes/bar/mockups/` | move `openspec/changes/bar` into `openspec/changes/archive/2026-12-09-bar/` | tab reloads within 5 s; `C` not listed |
| F7 | Edited and added mocks reach the page | state-transition | L1 | automated | open `A` page; accepted `B` | edit `A/mock.tsx`; edit `B/mock.tsx` | `A` edit visible within 5 s; `B` edit causes no render of `B` |
| F8 | Prism single-file entry | EP | L1 | automated | `DiffPanel*` tests with `vi.mock("react-syntax-highlighter/dist/esm/prism", () => ({ default: Stub }))` | render DiffPanel | `Stub` receives the code (not vacuous); no import of the barrel remains (grep in test) |

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|-------------|-----------|-------|-------------|-------|---------|---------------------|
| X1 | Load record | fault-injection (abort) | L1 | automated | injected measurement throws for one pane | `main("check", …)` | exit non-zero naming the pane; no partial `load.json` (no file, or previous file intact) |
| X2 | Load budget per document | fault-injection | L1 | automated | mock with a Locate problem but within budget | `main("check", …)` | `load.json` written with `pass:true`; exit non-zero for the Locate problem |
| X3 | Load record | fault-injection | L1 | automated | budget fails, other checks pass | `main("check", …)` | thumbnails still rendered; exit non-zero |

---

## Coverage summary

- Requirements covered: 12/12 (new: open-only, archive watch, budget, measurement, load record, hash scope, closed headless; modified: page-level, references, decision CLI, options, edited mocks)
- Scenarios by class: edge 12 · perf 3 · frontend 8 · error 3
- Scenarios by level: L1 25 · L2 0 · L3 0 · — 1
- Scenarios by disposition: automated 25 · manual-only 1

## New infra needed

- none (existing fixture browser harness and injectable `main("check", …, deps)`; `deps` gains a `measure` hook)
