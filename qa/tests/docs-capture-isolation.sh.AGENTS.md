# docs-capture-isolation.sh — index

L2 maintainer-run (repo checkout + docker; not in `run-all.sh`): docs capture with an unreadable fake `HOME/.pi` never reads it (#X6); a running worktree e2e harness keeps its transcript store (sha list) and container through a capture run (#X8). Frames are written (`frames/manifest.json` + frame files newer than the run start, #E40). Restores the committed `frames/`. See changes: add-public-docs-animated-tutorials, add-end-user-docs.
