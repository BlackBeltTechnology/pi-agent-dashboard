# pipeline-trust-settings.spec.ts — index

L3 for the per-folder pipeline-trust line (change: dashboard-grant-pipeline-trust, task 4.7; test-plan #F6). NOT YET VERIFIED in the harness; task stays unchecked until green.

- Setup: two pinned git folders under `/fixtures/e2e-ptrust-<RUN>-{trusted,untrusted}`, each with its own `.pi/openspec-pipeline.json` (`verify.test = echo <per-run token>`, so hashes are new per run); `beforeAll` `narrowTrust` hostGate=enforce (restored by the fixture); `afterAll` removes the folders.
- Flow: `/settings/openspec` → both rows show `pipeline-untrusted-<cwd>` → trust one through the real dialog (phrase from the shown hash) → only the other row keeps the line + `pipeline-review-<cwd>` → its button opens the dialog for that folder; Deny closes it, nothing trusted.
- Assumes the harness server is not launched by Electron (web dialog approves) and the pinned folders appear in the Folders list.
