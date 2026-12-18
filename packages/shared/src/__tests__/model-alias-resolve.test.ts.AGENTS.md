# __tests__/model-alias-resolve.test.ts — index

`resolveAliasRef`: direct refs pass; alias refs expand via the expander, ref level beats literal level; unresolved text = reason > error > generic no-provider error. See change: extract-roles-from-core (D2).
