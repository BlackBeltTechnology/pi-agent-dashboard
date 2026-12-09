# DOX — packages/extension/src/context-breakdown

Pure helpers for the context breakdown view. No pi/runtime imports; wire limits come from `@blackbelt-technology/pi-dashboard-shared/context-breakdown.js`. One row per source file.

| File | Purpose |
|------|---------|
| `bounds.ts` | `applyBounds(msg)` + `boundString`. Strings ≤ 200 chars (first 199 + `…`). Caps 300/300/50/50 → `(+N more)` `folded:true` entry (tools kind `unknown`, blocks kind `section`). Then UTF-8 size fold to 64 KiB: smallest entries of longest list, arithmetic byte tracking. Never folds `other` block. `counts` untouched. See change: add-context-breakdown-view. `boundString` never splits a surrogate pair (drops a dangling high half before `…`). |
| `measure.ts` | `measureSystemMessage(input)` → `{chars, counts, tools, contextFiles, skills, systemBlocks}` (no envelope). Blocks: `content` (if non-empty), one `section` per section except `project_context`/`skills`, one `other` = rendered − content − Σ sections. `chars.systemPrompt` = rendered − project_context − skills; tools 0 when empty. Item sizes in chars; skill = name+description+filePath. `shortenHome(path, home, platform)` boundary-safe `~`; win32 case-insensitive, `\` → `/`. See change: add-context-breakdown-view. |
