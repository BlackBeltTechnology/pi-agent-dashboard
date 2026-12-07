# floor-drift.test.ts — index

`parseFloor` keeps a valid `chunks` (ignores string/negative/fractional/NaN without making the floor malformed); `floorDrift` flags growth > 25% (+30%), not exactly 25%/shrink/no change, no verdict without a positive `chunks`. Task 11.2. See change: context-manager-kernel.
