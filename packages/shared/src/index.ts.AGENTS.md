# index.ts — index

Barrel re-exports for cumbersome symbols. Re-exports `doctor-core.js`, `node-version.js`, `ViewTarget` type, `fileKind` + `TEXT_EXTENSIONS` + `IMAGE_EXTENSIONS` + `ViewerKind`/`FileKind`/`FileKindResult` from `file-kind.js`, `isValidRoleName` + `RoleNameValidation` from `role-name-validation.js`. Most consumers import per-file via `exports` map. See change: add-custom-roles-ui.

P7: `isValidRoleName` / `RoleNameValidation` no longer re-exported (`role-name-validation.ts` moved to `packages/roles-plugin/src/shared/`). See change: extract-roles-from-core (P7).
