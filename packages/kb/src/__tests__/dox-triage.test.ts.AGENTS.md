# __tests__/dox-triage.test.ts — index

Vitest for `dox-triage.ts`. Row parsing (targeted replace, byte-identical elsewhere, no-op on absent path) + `resolveBaseline`/`buildWorkItems` against a real temp git repo. Asserts the diff spans UNCOMMITTED working-tree edits.
