# git-get.test.ts — index

Git `context_get` + missing provider (E37): `context_get {scope:git, ref:pr/12}` text+`details` equal `kb_get` (`untrusted:true`); no `gitSearch`/`gitGet` bound → `(git unavailable)`, outcome `unavailable`, `found:false`. Fixture: `helpers/git-rig.ts`. Task 9.9e. See change: context-manager-kernel.

R8 B4 (amended "context_get on git passes through kb_get"): read-only fetch. Cases through tool entry points: same indexed snapshot → equal text+`details`; scenario "Git ref on a cold or stale index" cold (`not indexed yet`, `countingForge` calls `{list:0,comments:0}`, `kb_get` then refreshes) and stale (clock +1 h: `context_get` returns cached `comment 1`, no request; `kb_get` fetches `comment 2`). See change: context-manager-kernel (review r8 B4).
