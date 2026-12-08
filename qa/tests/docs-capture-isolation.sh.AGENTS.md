# docs-capture-isolation.sh — index

L2 maintainer-run (repo checkout + docker; not in `run-all.sh`): docs capture with an unreadable fake `HOME/.pi` never reads it (#X6); a running worktree e2e harness keeps its transcript store (sha list) and container through a capture run (#X8). Restores the committed screenshots. See change: add-end-user-docs.
