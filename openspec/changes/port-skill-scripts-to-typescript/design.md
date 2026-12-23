# Design

## Context

See proposal.md for motivation. Constraints found in the code:

- Node 26 refuses to strip types under `node_modules` (`ERR_UNSUPPORTED_NODE_MODULES_TYPE_STRIPPING`), which is where published skills are installed. Plain `node script.ts` is therefore not an option (checked on v26.13.1).
- `packages/video-transcription/.pi/skills/youtube-srt/scripts/build-catalog.py`, run on the local extracts (2,200 records, 1,338 models), reproduces all 21 generated files in `docs/models/` byte for byte. This is the parity baseline.
- CI installs ffmpeg only on shards that run a `pytest-*.test.ts` file (`.github/workflows/ci.yml:351`, `:362`; `.github/workflows/nightly-tests.yml:100`, `:110`).
- `packages/video-production/.pi/skills/footage-redaction/scripts/redact.py` formats filter numbers with `%g`, writes to `<out>.partial` and renames, and allows ffmpeg 3,600 s.
- `packages/dashboard-plugin-skill/src/scripts/register-workspace.sh` has no test; `grep-tui-surface.sh` is covered by `packages/dashboard-plugin-skill/src/__tests__/grep-prelude.test.ts`.
- `npm run lint` type-checks only `packages/*/src` (`tsconfig.json`). Files under `.pi/skills/` are checked only when a file under `src` imports them, as `packages/extension/src/__tests__/dashboard-bus-spawn-command.test.ts:8` does.
- `packages/skap` has no test project, and `packages/skap/package.json` publishes only `.pi/skills/`, `README.md` and `NOTICE`.

## Goals / Non-Goals

**Goals:**
- Same arguments, exit codes and output as the Python versions, except where listed under Decisions.
- No Python needed on the host for the four ported helpers.

**Non-Goals:**
- New features, or restructuring beyond what the port needs.
- A shared library across the four packages. They are published separately and share almost no code.
- A lint rule that forbids Python in skills. Several skills need it.

## Decisions

- **Runtime:** `.ts` files in the current script folders, run with `npx --yes tsx` (user decision; `--yes` avoids an interactive download prompt). A `.mjs` launcher would add a `tsx` dependency and files to three packages; `.mjs` with JSDoc is not TypeScript.
- **No npm imports:** scripts use Node built-ins only, because `npx tsx` does not install a skill's dependencies.
- **Script shape:** each file exports what its tests use and runs `main` only when the real path of the script file equals the real path of `process.argv[1]`. The two shorter checks can be false for a direct run, and the script would then exit 0 without doing anything: comparing the paths as given fails behind a symlinked install, and `import.meta.main` is undefined when tsx loads the file as CommonJS (a skill folder copied outside a `"type": "module"` package). For the same reason scripts use no top-level `await`.
- **Static imports from tests:** every script's test imports the script as well as running it. That brings it into the type check, lets the test selector link script and test, and keeps knip from reporting an unused file. Export only what a test imports, because the knip baseline allows no unused exports.
- **Child processes (`redact.ts`, `skap_run.ts`):** asynchronous `spawn` with an argument vector, no shell, and `windowsHide: true`. Output is collected in full, because `spawnSync` stops at its 1 MB default and raw detection frames exceed that. Current timeouts stay (3,600 s for ffmpeg, `SKAP_CLI_TIMEOUT` for skap). On a timeout the child gets SIGKILL, as in Python, and the script stops reading its pipes at once, so a surviving grandchild such as skap's Chromium cannot hold it open.
- **Interrupts in `redact.ts`:** on SIGINT or SIGTERM, during detection or encoding, stop ffmpeg, wait for it to exit (SIGKILL after 5 s), then remove `.partial` and exit 130 or 143. A probe confirmed that SIGTERM sent to the `npx` process reaches the script and that npx waits for its cleanup.
- **Number formatting:** a small helper reproduces Python's `%g` (6 significant digits) so filter graphs match. Window rounding stays at 3 decimals. Both round exact ties to even, as Python does; `toFixed` and `toPrecision` do not (`1000.125` must give `1000.12`).
- **Catalog serialization:** `models.jsonl` keeps Python's layout: keys sorted at every level, `", "` and `": "` separators, non-ASCII unescaped. Title truncation counts code points, and category ties go to the first one seen.
- **Accepted differences:**
  - Integral floats lose their `.0` (`7.0` becomes `7`), in `--dry-run` JSON, `models.jsonl` and catalog cells. The current data has none.
  - A literal `NaN` or `Infinity` in a redaction spec is rejected as invalid JSON, still with exit code 2, instead of naming the field.
  - Option names must be written in full. Python's argparse also accepted unique prefixes such as `--sp`. `--opt=value`, `-h` and exit code 2 for usage errors stay.
  - Messages keep the field name but print values the JavaScript way (`null`, not `None`).
  - `skap_run` prints its result line on a timeout, a CLI that cannot start and `--max-tris` without a number. The Python version crashed with a traceback in those cases.
  - `rgb` values such as `20.0` are accepted, because JavaScript cannot tell them from `20`.
  - `register-workspace`, `grep-tui-surface` and `skap_run` write non-ASCII characters as they are, not as `\uXXXX`. The Python version rewrote such characters in `package.json`.
  - The generated catalog text names `build-catalog.ts` and its `npx --yes tsx` command.
- **Preserved details that are easy to lose:** `skap_run` resolves symlinks before choosing the asset's folder, and still runs skap and prints a result when the asset does not exist. `grep-tui-surface` and `skap_run` treat a lone CR as a line break. `grep-tui-surface` reads symlinked files, but does not follow symlinked folders.
- **CI:** a new `ffmpeg` output on the `pool` step is true for pytest wrappers, for the redaction test, and when the selection is unenumerated. `uv` stays tied to `pytest`. The redaction test stays in `env-gated.json`, so a skipped real encode still fails CI. Without ffmpeg the case must report as skipped, never return early, because an early return counts as a pass.

## Seams under test

- `redact.ts` functions with an injected process runner. Catches validation, window, graph and cleanup errors. Misses real ffmpeg behaviour.
- `redact.ts` command line with real ffmpeg. Catches graphs that ffmpeg rejects and wrong output frames. Misses codec differences between ffmpeg builds.
- `redact.ts` command line with a fake ffmpeg and ffprobe on `PATH` (new: signals, large output and exit codes need a real process). Catches cleanup, buffering and exit-code errors. Misses real ffmpeg behaviour.
- The existing CI checks: test selector, executed-files check and workflow contract tests. Catch a redaction suite that CI no longer selects, equips or requires. Miss runner outages.
- `skap_run.ts` command line with a fake CLI through `SKAP_BIN`. Catches gate, parsing and exit-code errors. Misses changes in real skap output.
- `build-catalog.ts` command line on a small committed fixture, with expected output captured from the Python version. Catches formatting, ordering and tier errors. Misses cases absent from the fixture; the one-time full run covers those.
- `grep-tui-surface.ts` command line (existing test) and `register-workspace.ts` command line (new, it has no test today).
- One launch test per script, run with tsx from a temporary `node_modules/` folder, copied and symlinked, and from a folder without a `package.json` (new). Catches the type-stripping failure and the silent no-op that only installed users would see. Misses the `npx` download.

## Risks / Trade-offs

- [tsx kills a script that takes more than about 60 ms to report a SIGTERM, so on an overloaded machine cleanup may not run] → Signal handlers are installed before ffmpeg starts and the main loop never blocks. The output path is still safe, because only a finished encode is renamed to it; at worst a `.partial` file stays.
- [`npx tsx` needs network on first use when tsx is missing] → Each `SKILL.md` states this. `python3` was often preinstalled, so this is a real cost of the port.
- [`npx` can prompt before downloading] → `npx --yes tsx` in every `SKILL.md` and in the generated catalog text.
- [A subtle porting difference changes a redaction, and sensitive content stays visible] → Before the Python file is deleted, compare filter graphs from both versions over a set of specs. The skill's mandatory visual check stays.
- [CI skips the real-encode test unnoticed] → The ffmpeg gate and the `env-gated.json` entry change in the same commit as the test.

## Migration Plan

Port each script next to its Python original, compare the two, then delete the original in the same task group. Groups are independent and can ship separately. Rollback is a revert.
