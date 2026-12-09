# kb-settings-sources-search.spec.ts — index

L3. KB settings: Browse… folder pick + test search finds fixture heading; untrusted remote shown not-trusted and never fetched. Reverts its config edits. See change: improve-kb-settings-sources-and-search.

See change: redesign-kb-folder-page-and-stale-resolver — runs on the Folder settings KB page: Add source is a dialog (`kb-source-add-open`), Save is the host `save-btn` ("Save and reindex"), remove is ⋮ → `kb-source-delete`, counts read from `kb-row-index`. Adds #X13: config GET 500 → `kb-load-error` notice with the message, no `save-btn`/`settings-save-bar`.
