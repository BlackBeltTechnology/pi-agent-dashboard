# openspec-poller.ts — index

Aggregates `openspec list`+`status` into `OpenSpecData`. `pollOpenSpec(cwd)` sync (bridge),… → see `openspec-poller.ts.AGENTS.md` `deriveArtifactStatus` reports `tasks: ready` (not `blocked`) when no tasks are authored but proposal+design+specs are all done — CLI parity. See change: fix-optimistic-prompt-stuck-sending.

`deriveArtifactStatus` emits `dependencies` artifact only when change `.openspec.yaml` declares `schema: pi-spec-driven` (`readChangeSchema`). `done` iff `dependencies.yaml` exists; else `ready` iff proposal+specs done; else `blocked`. Unauthored `tasks` needs it `done` for `ready`. Mirrors CLI (probed). See change: add-workflow-schema-planning-rules-patch (#1267).

`status --all` path: `runOpenSpecStatusAll(cwd)` → raw `{stdout,stderr,exitCode,failure?}` (`statusAllRawFromResult`); `buildOpenSpecDataFromStatusAll({cwd,openspecDir,rootPath,entries,orderMtimes})` async → `{data, extras}`: local task counting (OpenSpec task-line rule; `apply.tracks` via `resolveApplyTracks`: project `openspec/schemas/<n>/schema.yaml` → user `$XDG_DATA_HOME/openspec/schemas`, first existing wins, memoized by mtime, `yaml`), canonical artifact order, per-change `error`, promote-only design/specs overrides, newest-first order. `userSchemasDir()` mirrors OpenSpec. Fallback path (`list`+`deriveArtifactStatus`) unchanged. `pollOpenSpecAsync` unused by server. See change: use-openspec-status-all.

pi-spec-driven skips the design override: `statusResults` entries carry `schemaName` (from `status --all`/`--change`), else resolved via `probe.localSchemaName` on the fallback path; passed to `evaluateLocalDesignSatisfaction`. `createFsProbeFactory` forwards `localSchemaName`. See change: add-pi-spec-driven-schema.
