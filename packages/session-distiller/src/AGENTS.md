# DOX — packages/session-distiller/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `cluster.ts` | Cross-session cluster + recurrence gate. `mergeIntoStore`, `promote`, `loadStore`/`saveStore`. Promote when distinct sessionIds >= N (default 3). `candidates.json` store. |
| `distill.ts` | Distill artifact + confidence decay. `distill`, `computeConfidence`, `CONFIDENCE_FLOOR`. Provenance `{sessionIds, model, date, confidence}`. Decay by age/model-change; workarounds decay fastest. |
| `jsonl-reader.ts` | Standalone JSONL reader. `parseSessionText`, `readSession`, `sessionHeader`, `readSessionHeader` (first line only — scope without slurping a huge session). Skips+counts malformed lines. See change: add-session-step-table. |
| `lora/dedup.ts` | Exact-hash → MinHash/LSH → optional embedding dedup. `Deduper`, `MinHashIndex`, `normalizeForHash`. Streaming; keeps signatures only. See change: add-lora-dataset-export-skill. |
| `lora/examples.ts` | Per-assistant-turn examples with full prior context. `buildExamples`, `estimateTokens`. Target never truncated; too-long target dropped. Corrected targets skipped. See change: add-lora-dataset-export-skill. |
| `lora/export.ts` | LoRA export orchestrator. `exportDataset`, `listSessionFiles`. Pipeline scope→quality→examples→scrub→reserved-token→dedup→caps→spool→split→format. Writes train/val/test/golden/stats. See change: add-lora-dataset-export-skill. |
| `lora/main.ts` | CLI for `build-lora-dataset` bin. `main(argv)`. Requires `--out --context-tokens --min-score`; no silent defaults. See change: add-lora-dataset-export-skill. |
| `lora/quality.ts` | Terminal-state quality filter. `assessEpisode`, `trimCorrectionTail`, `hasRecovery`, `complexityScore`. Reuses `episodeVerifiedGood`. See change: add-lora-dataset-export-skill. |
| `lora/scrub.ts` | Mandatory scrub gate over `pi-dashboard-shared/secret-patterns`. `scrubText`, `secretScan`, `scrubMessages`, `residualSecrets`. Seam for shared `scrub.ts` from context-manager-lessons-and-cues. See change: add-lora-dataset-export-skill. |
| `lora/split.ts` | Split by session, never by turn. `splitBySession`. Held-out round-robin across (project, task-type) strata; seeded. See change: add-lora-dataset-export-skill. |
| `lora/stats.ts` | Deterministic stats report. `StatsAccumulator`, `StatsReport`. Counts, task/tool dist, length histogram, dedup ratio, success labels, drop reasons. See change: add-lora-dataset-export-skill. |
| `lora/template.ts` | Pluggable chat template + loss-mask assert. `chatml`, `TEMPLATES`, `assertLossMask`, `findReservedToken`, `LossMaskError`. See change: add-lora-dataset-export-skill. |
| `lora/types.ts` | LoRA export types. `LoraExample`, `LoraMessage`, `ExampleMeta`, `SplitName`, `SuccessLabel`. See change: add-lora-dataset-export-skill. |
| `main.ts` | Orchestrator. `run()`, `main()` CLI. Pipeline harvest→segment→extract→cluster→promote→distill→route. Dry-run default; `--apply` persists watermark+store. `--step-table` dispatches to `steptable-cli.ts`. |
| `route.ts` | Dedup + route + dry-run plan. `buildRoutePlan`, `sinkFor`, `summarizePlan`. procedure→skill_manage; fault/correction→memory(failure); decision→memory(project); doc→docs. Rule correction flags +AGENTS.md patch. |
| `segment.ts` | Segment trajectory into task episodes. `segment`, `isCorrection`. Boundaries: fresh user task, name change, time gap. Correction lexicon excluded from boundaries. |
| `signals.ts` | Five signal detectors + verification gate. `detectFaults`/`detectDecisions`/`detectCorrections`/`detectProcedures`/`detectDocumentation`, `extractSignals`. Drops unverified non-doc candidates. `errorClass(text)` exported — sim-extension builds `err:<tool>:<class>` signatures with it; changing it changes every recorded signature. See change: add-self-improvement-memory. `isError` checks use `=== true/false`: absent is unknown, never verified-good. |
| `steptable-cli.ts` | `--step-table` CLI. `parseStepTableArgs`, `stepTableMain`. Dry-run (temp dir) default; `--apply` persists tables+report+state; `--full`, `--include-harness`, `--min-tool-calls`, `--repo-root`, `--arms-dir`, `--sessions-root`, `--out`. |
| `steptable-detect.ts` | Pure detectors. `splitShell`, `analyzeTestCommand` (command-segment position only; pipe shape, pipefail, exit reliability, internal logPath), `summaryVerdict`, `isKbEquivalent`, `isGrepInvocation`, `argKindOf`, `pathKeyOf`. Explicit `TEST_RUNNERS`/`TEST_WRAPPERS`; `node` is not a wrapper. |
| `steptable-detector-sample.json` | Hand-labelled command strings scoring the test-invocation detector (precision/recall in the report). |
| `steptable-extract.ts` | `extractSession`: events→`buildTrajectory`→`segment`→text-free `StepRow`s, `InvocationFact`s, per-episode `kbBeforeGrep`. Direct verdict (summary line or reliable exit), `log-reread` recovery. No JSON.parse, no own pairing. |
| `steptable-guard.ts` | Text-free emitter guard. `serializeStep`/`serializeEpisode`: closed kind per field, pinned key order, throws `TextFreeViolation` (never truncates, never echoes the value). |
| `steptable-harness.ts` | Scope + harness arms + eras. `loadManifests` (every `arms*.json`, abort on missing/unparsable), `harnessTagOf` (exact repo-relative equality, `unknown-arm` catch-all), `doctrineEraOf`/`contextEraOf` (pinned constants). |
| `steptable-infer.ts` | `episodeOutcome`; behavioural inference: red-only, per-stratum, nested temporal CV, Wilson cell suppression (`cellEmits`, half-width < 0.15), readLog falsification rule. Never emits green. |
| `steptable-report.ts` | `Aggregates`, `renderReport`, `scoreDetector`, `reconcileDetectors`. Disclaimer + `scripts/ab-context` named with every correlation section. |
| `steptable-store.ts` | Incremental state under `<out>/state/`: per-file identity (path,size,mtime), version-keyed (mismatch wipes). `listSessionFiles`, `loadIndex`, `writeSessionFile`. |
| `steptable.ts` | `runStepTable`: extract→classify (scope, harness, threshold)→global inference→stream `steps.jsonl`/`episodes.jsonl`/`report.md`. `computeExtractorVersion`, `PEAK_RSS_BOUND_BYTES` (2×M). Pure fn of (JSONL × extractorVersion). See change: add-session-step-table. |
| `trajectory.ts` | Normalize events to trajectory. `buildTrajectory`, `pairToolCalls`. Pairs `toolCall.id` to `toolResult.toolCallId`; flags `ambiguous` on duplicate ids. `ToolResult.isError` is an optional KEY (absent ≠ false); `Turn.model` honours mid-session `model_change`. See change: add-session-step-table. |
| `types.ts` | Shared types. `RawEvent`, `Trajectory`, `Turn`, `ToolPair`, `Episode`, `Candidate` union. Step table: `StepRow`, `EpisodeRow`, `STEP_FIELDS`/`EPISODE_FIELDS` (pinned order), `FEATURE_SCHEMA_VERSION`. |
| `watermark.ts` | Watermark + session listing. `readWatermark`/`writeWatermark`, `listNewerSessions`, `timestampFromName`, `sessionDirName`, `cwdHash`. State under `~/.pi/agent/distill-session-knowledge/<cwd-hash>/`. |
