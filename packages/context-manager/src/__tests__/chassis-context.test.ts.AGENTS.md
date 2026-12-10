# chassis-context.test.ts — index

`context` hook: messages chain over consumers in `order`; no change → no result; X2: throwing consumer skipped, messages equal the others' output, one warning (`o/context#0`) over 5 builds; earlier output kept when a later consumer throws. Task 2.8. See change: context-manager-blackhole-fork.
