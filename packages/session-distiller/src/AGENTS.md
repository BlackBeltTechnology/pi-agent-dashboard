# DOX — packages/session-distiller/src

Files in this directory. One row per source file.

| File | Purpose |
|------|---------|
| `cluster.ts` | Cross-session cluster + recurrence gate. `mergeIntoStore`, `promote`, `loadStore`/`saveStore`. Promote when distinct sessionIds >= N (default 3). `candidates.json` store. |
| `distill.ts` | Distill artifact + confidence decay. `distill`, `computeConfidence`, `CONFIDENCE_FLOOR`. Provenance `{sessionIds, model, date, confidence}`. Decay by age/model-change; workarounds decay fastest. |
| `jsonl-reader.ts` | Standalone JSONL reader. `parseSessionText`, `readSession`, `sessionHeader`. Skips+counts malformed lines. |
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
| `main.ts` | Orchestrator. `run()`, `main()` CLI. Pipeline harvest→segment→extract→cluster→promote→distill→route. Dry-run default; `--apply` persists watermark+store. |
| `route.ts` | Dedup + route + dry-run plan. `buildRoutePlan`, `sinkFor`, `summarizePlan`. procedure→skill_manage; fault/correction→memory(failure); decision→memory(project); doc→docs. Rule correction flags +AGENTS.md patch. |
| `segment.ts` | Segment trajectory into task episodes. `segment`, `isCorrection`. Boundaries: fresh user task, name change, time gap. Correction lexicon excluded from boundaries. |
| `signals.ts` | Five signal detectors + verification gate. `detectFaults`/`detectDecisions`/`detectCorrections`/`detectProcedures`/`detectDocumentation`, `extractSignals`. Drops unverified non-doc candidates. `errorClass(text)` exported — sim-extension builds `err:<tool>:<class>` signatures with it; changing it changes every recorded signature. See change: add-self-improvement-memory. |
| `trajectory.ts` | Normalize events to trajectory. `buildTrajectory`, `pairToolCalls`. Pairs `toolCall.id` to `toolResult.toolCallId`. |
| `types.ts` | Shared types. `RawEvent`, `Trajectory`, `Turn`, `ToolPair`, `Episode`, `Candidate` union (fault/decision/correction/procedure/documentation). |
| `watermark.ts` | Watermark + session listing. `readWatermark`/`writeWatermark`, `listNewerSessions`, `timestampFromName`, `sessionDirName`, `cwdHash`. State under `~/.pi/agent/distill-session-knowledge/<cwd-hash>/`. |
