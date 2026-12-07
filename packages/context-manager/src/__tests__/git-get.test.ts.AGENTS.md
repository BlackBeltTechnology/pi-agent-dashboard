# git-get.test.ts — index

Git `context_get` + missing provider (E37): `context_get {scope:git, ref:pr/12}` text+`details` equal `kb_get` (`untrusted:true`); no `gitSearch`/`gitGet` bound → `(git unavailable)`, outcome `unavailable`, `found:false`. Fixture: `helpers/git-rig.ts`. Task 9.9e. See change: context-manager-kernel.
