# model-catalogue.ts — index

`catalogueRowToModelInfo(row)` maps a `GET /api/models` row to `ModelInfo` (no `metadataSource`); `mergeModelOptions(catalogue, sessionModels)` dedupes by `provider/id`, session row wins.
