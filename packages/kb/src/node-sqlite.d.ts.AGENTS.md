# node-sqlite.d.ts — index

Ambient shim `declare module "node:sqlite"` (DatabaseSync + StatementSync surface used by `sqlite-store.ts`). Pins @types/node 20.x lacks `node:sqlite` typings (ship in >= 22.5) so root `tsc`/kb build fail TS2307; shim resolves without a dep bump. Delete when @types/node >= 22.5. See change: adopt-pi-074-080-features. Declares module function `backup(sourceDb,path,{rate})` (Node ≥22.19), not a `DatabaseSync` method. See change: fix-kb-index-integrity.
