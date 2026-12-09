# model-catalogue.ts — index

`catalogueRowToModelInfo(row)` maps a `GET /api/models` row to `ModelInfo` (no `metadataSource`); `mergeModelOptions(catalogue, sessionModels)` dedupes by `provider/id`, session row wins.

`CatalogueModelRow.name?`; `catalogueRowToModelInfo` keeps `name` when non-empty, no `name` property otherwise. Test AE30. See change: redesign-settings-ux-and-onboarding.
