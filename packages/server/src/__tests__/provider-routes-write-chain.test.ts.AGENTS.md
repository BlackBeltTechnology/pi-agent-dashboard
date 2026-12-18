# provider-routes-write-chain.test.ts — index

test-plan #B32 (task 2.24): a `providersFile.update` role mutator held on a deferred promise makes a concurrent `PATCH /api/providers/anthropic` wait; final file has both changes, role write first. See change: extract-roles-from-core.
