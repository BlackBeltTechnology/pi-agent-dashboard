# DOX — packages/sim-extension

Self-Improvement Memory (SIM) pi extension + pi-free core + `pi-sim` CLI. See change: add-self-improvement-memory.

| File | Purpose |
|------|---------|
| `bin/pi-sim.mjs` | CLI launcher: runs `src/cli.ts` via `node --import tsx`. Bin `pi-sim`. |
| `package.json` | `pi.extensions: [src/extension.ts]`; exports `.` (extension), `./core` (pi-free library), `./observe-worker` (worker entry). Deps: shared, session-distiller, tsx. |
| `README.md` | User doc: install, harness globs, `sim` tool, delivery, observation, `pi-sim` commands, on-disk layout. |
| `vitest.config.ts` | node env, forks, `PARALLEL_MAX_WORKERS`; excludes `*.integration.test.ts` (real-process lane in `packages/server`) + budget files; aliases shared + session-distiller to worktree source. |
