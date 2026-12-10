# DOX — packages/skill-search-settings-plugin/src/shared

Files in this directory. One row per source file. See change: add-context-manager-skill-search.

| File | Purpose |
|------|---------|
| `skills-settings.ts` | Client+server shared. `skillNameProblem(name)` (pi name rules → machine code), `validateBody(body)` (`{enabled?, pinned?, hint?}` only; `pinned` ≤ 50 unique names; per-key lowercase error codes), `DEFAULT_PINNED` (equal to the context manager's, pinned by the manifest test), `MAX_PINNED`. |
