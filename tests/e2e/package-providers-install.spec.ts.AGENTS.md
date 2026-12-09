# package-providers-install.spec.ts — index

L4 I1 for package-registered-provider-loading (test-plan #I1, task 9.4). Real server + pi loader, no staged routes. Installs `fixtures/pi-provider-fixture` via `POST /api/packages/install` (global, source = repo abs path; harness overlay mounts host CWD at same path). Polls `GET /api/package-providers` + `GET /api/models` for `fixture-llm`; asserts From packages row + "3 models" pill; removes via `POST /api/packages/remove`; asserts both gone.
Key: harness has no `FIXTURE_LLM_KEY` env passthrough → `PUT /api/provider-auth/api-key` stores one; `DELETE /api/provider-auth/fixture-llm` in `finally`.
Status: written, not run on harness.

See change: package-registered-provider-loading.
