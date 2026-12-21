# version-range-syntax.ts — index

`isValidVersionRange(range)`. Dependency-free semver range syntax check (`||`, `^ ~ < > =`, x-ranges, hyphen). Used by `manifest-validator.ts` for `requires.piExtensionVersions`; runs in Vite build so no `semver`. See change: move-subagents-to-plugin.
