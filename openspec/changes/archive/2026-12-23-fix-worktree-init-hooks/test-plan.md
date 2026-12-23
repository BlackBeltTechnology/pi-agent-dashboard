# Test Plan — fix-worktree-init-hooks

| id | requirement | level | disposition | input | trigger | expected observable |
|----|-------------|-------|-------------|-------|---------|---------------------|
| E1 | Seeded Go gate: no dependencies | L1 | automated | `go.mod` only; stub `go` exits 0 | run gate | non-zero exit (no init); `go` called offline |
| E2 | Seeded Go gate: committed `go.sum`, empty cache | L1 | automated | `go.sum` present; stub `go` exits 1 | run gate | exit 0 (init needed) |
| E3 | Homebrew PATH: directory exists | L1 | automated | GUI PATH | `buildSpawnEnv` | entry present before `/usr/bin` |
| E4 | Homebrew PATH: directory absent | L1 | automated | GUI PATH | `buildSpawnEnv` | entry absent |
| E5 | Homebrew PATH: already on PATH | L1 | automated | PATH with the entry | `buildSpawnEnv` | one entry, order kept |
| E6 | Seeded Go gate: read-only | L1 | automated | `go.mod` only; stub `go` writes `go.sum` beside the modfile | run gate | no `go.sum` in the project |
| E7 | Homebrew PATH: similar entry | L1 | automated | PATH with `/opt/homebrew/bin-backup` | `buildSpawnEnv` | `/opt/homebrew/bin` added |
| M1 | Repo hook completes | L1 | manual-only | fresh worktree | run the hook command, then the gate | exit 0; `index.db` exists; gate reports no init |
