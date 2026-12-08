# git-get.test.ts — index

Git `context_get` = `kb_get` path (task 13.6). Own `boot()`: kernel + real kb-extension, per-copy `baseDir`, forge/clock/`git` probe recorder. `gatedForge()`: list and comments requests wait on gates, count at request start.

Cases:
- (a) same indexed snapshot + cached comments: `context_get {section, neighbors:1}` equals `kb_get` (text + details, `untrusted`, no `outcome`); forge untouched.
- (b) two cold copies: one `list` per tool; equal text and details.
- (c) pending refresh, list gate closed, `searchWaitMs` 2000: abort → cancelled line + `{found:false, aborted:true}`; no comments request after gate opens; every probe `timeoutMs === 500`; `kb_get` on own copy has no probe timeout.
- (d) comments request held: abort → cancelled; after gate opens, second `context_get` renders `comment 1`, one comments request.
- (e) no provider: `(git unavailable)`, `found:false`; search outcome `unavailable`.
- (f) throwing `gitGet`: `kb: retrieval failed (git provider error: boom)`, `{found:false, failed:true}`.

Fixture: `helpers/git-rig.ts`. Fail-before: (b), (c), (d) and kb-extension case 5.6 (read-only path started no sync). See change: context-manager-kernel (tasks 9.9e, 13.6).
