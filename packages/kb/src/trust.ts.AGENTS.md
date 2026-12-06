# trust.ts — index

TOFU trust store for remote sources. fs sources skip trust. npm/git/https confirm on first fetch. Keyed by sha256(canonical(SourceSpec)). `save` atomic (tmp+rename); `recordTrust` returns boolean. See change: improve-kb-settings-sources-and-search.
