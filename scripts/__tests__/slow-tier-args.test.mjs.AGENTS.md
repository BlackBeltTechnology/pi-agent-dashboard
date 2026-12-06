# slow-tier-args.test.mjs — index

Drives `scripts/slow-tier-args.mjs` via `--root` fixture workspaces (tmpdir, no vitest). E1/E2 switch values; E3 manifest validation matrix in both switch states; E4/E5 owning-project resolution; E6 `--list`; E7 `package.json` `test:parallel`/`test:slow` shape; X1 real `test:parallel` script text with a stub `vitest` on PATH (broken manifest → non-zero, stub never runs). Switch name assembled, never literal (E12 scan).
See change: purge-low-signal-tests.
