# monaco-lazy-load.spec.ts — index

Playwright E2E: Monaco loads on demand. Cold `/` load → zero `/assets/monaco-*` requests. Deep-link `hello.txt` → `monaco-*.js` + `monaco-*.css` fetched, `.monaco-editor` mounts. `README.md` + `md-edit-toggle` → MarkdownEditor mounts. Zero `pageerror`. Uses `spawnFreshGitSession`. See change: fix-monaco-eager-preload (test-plan #S5).
