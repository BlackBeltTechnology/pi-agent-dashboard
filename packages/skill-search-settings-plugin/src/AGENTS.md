# DOX — packages/skill-search-settings-plugin/src

Files in this directory. One row per source file. See change: add-context-manager-skill-search.

| File | Purpose |
|------|---------|
| `i18n.ts` | Plugin i18n catalog (`zh-CN`, `hu`; English at call sites). Keys merged under `plugin.skill-search-settings.*`; both locales keep identical key sets. |
| `__tests__/manifest.test.ts` | Manifest validates; library-embed claim, `requires.piExtensions`, `hostApi`, operate tiers, MCP denylist; built-in pinned list equals the context manager's `DEFAULT_PINNED`. |
