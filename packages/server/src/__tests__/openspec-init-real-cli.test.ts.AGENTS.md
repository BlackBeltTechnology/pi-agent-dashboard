# openspec-init-real-cli.test.ts — index

Pinned real CLI through `POST /api/openspec/{init,update}`; private `HOME` per case. Never skips: missing or other CLI version fails `beforeAll`. E7 new project → `.agents/skills`, home untouched. E8 `worktreeInit` command in a checkout with this repo's config → `git status` clean. E9 update moves 1.14.3 skills, keeps user files. X3 edited global skills → 500 + CLI message. See change: upgrade-openspec-cli-2.
