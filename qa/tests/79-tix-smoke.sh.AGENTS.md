# 79-tix-smoke.sh — index

`tix` install smoke, Linux + macOS (#E69). Packs `packages/tix-api` + `packages/tix`, or takes `TIX_TARBALLS=<dir>`. `npm install -g` into throwaway prefix + HOME. Cycle: init, new, move, attach, commit, push to `file://` bare origin (git-lfs standalone transfer), fresh clone holds pointer, `tix fetch`, sha256 = row, validate. Fails without git-lfs (provisioned in `qa/packer/scripts`). SKIP without tarballs or installed checkout. See change: ticket-handler-cli.
