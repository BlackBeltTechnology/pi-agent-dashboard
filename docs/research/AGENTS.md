# DOX — docs/research

Research dossiers + explore-only spikes. One row per file. Per-file detail in `<File>.AGENTS.md` sidecars (pull-only). Path-alphabetical.

| File | Purpose |
|------|---------|
| `agent-bash-sandboxing.md` | Explore-only. Isolates arbitrary-bash file/dir access (path-gate: read/write/edit… → see `agent-bash-sandboxing.md.AGENTS.md` |
| `agent0-self-evolving-loop-adaptation.md` | Explore-only. Agent0 (arXiv 2511.16043) → pi-dashboard. → see `agent0-self-evolving-loop-adaptation.md.AGENTS.md` |
| `anti-slop-prose-multilingual.md` | No impl. AI-prose tell linter for YouTube, en+hu; two-layer universal+locale override model; new… → see `anti-slop-prose-multilingual.md.AGENTS.md` |
| `arex-deep-research-models.md` | No impl. AREX models (`AREX-Turbo`/`AREX-Base`/`AREX-2`), Apache-2.0, XML tool calls; register via `models.json`. → see `arex-deep-research-models.md.AGENTS.md` |
| `astabrief-local-report-generation.md` | No impl. AstaBrief-8B (Ai2, Apache-2.0): excerpts → cited report, one pass; not agent. → see `astabrief-local-report-generation.md.AGENTS.md` |
| `auto-trigger-plan-proposal.md` | Auto-trigger `plan-proposal` on `proposal.md` draft. Explore-only. → see `auto-trigger-plan-proposal.md.AGENTS.md` |
| `bridge-transport-and-identity.md` | No impl. P2P vs WebSocket for bridge↔server. → see `bridge-transport-and-identity.md.AGENTS.md` |
| `browser-probe-and-ship-traps.md` | Method half of 2026-08-26/27 marketing-site session: headless-browser probes verify… → see `browser-probe-and-ship-traps.md.AGENTS.md` |
| `browser-provider-registry.md` | Explore-only. Verdict: named-browsers registry, NOT Chrome extension;… → see `browser-provider-registry.md.AGENTS.md` |
| `browser-relay-playwright-extension.md` | Explore-only. Verdict: reuse MS Playwright Extension… → see `browser-relay-playwright-extension.md.AGENTS.md` |
| `cactus-whistle-hungarian.md` | → see `cactus-whistle-hungarian.md.AGENTS.md` |
| `cli-anything-adaptation.md` | Explore-only, no impl. CLI-Anything (HKUDS) → pi-dashboard: preview trajectory, video doctor, app-wrap skill, capability preflight → see `cli-anything-adaptation.md.AGENTS.md` |
| `clm-system-one.md` | CLM as System One backend. Wire `/v1/systemone`, `http` kind. → see `clm-system-one.md.AGENTS.md` |
| `containerized-spawn.md` | No impl. Container spawn (docker/podman) for pi: A whole-pi-in-container vs B tool delegation… → see `containerized-spawn.md.AGENTS.md` |
| `context-injection-ab-test.md` | A/B non-inferiority experiment: pi context injections. Harness `scripts/ab-context/`. → see `context-injection-ab-test.md.AGENTS.md` |
| `dmd-phased-dmd-video-distillation.md` | DMD / DMD2 / Phased DMD (arXiv 2510.27684, CVPR 2026) few-step distillation of video diffusion… → see `dmd-phased-dmd-video-distillation.md.AGENTS.md` |
| `electron-embedded-agent-browser.md` | Explore → OpenSpec `add-electron-local-agent-browser`. Partial impl, uncommitted. `WebContentsView` + `webContents.debugger` impersonates Playwright ext (wire v2). Pane native placement, pop-out/dock, `@electron` opt-in. obscura.sh = experiment. No Chrome profile reuse (phase 2 cookie import). 2026-12-14. |
| `flux-3-video-production.md` | Research + plan only. FLUX 3 as optional `--backend flux3` i2v + keyframe backend for `video-production`. → see `flux-3-video-production.md.AGENTS.md` |
| `gae-geometry-native-autoencoder-skill.md` | Research + skill plan. TencentARC GAE (arXiv 2609.24981) → proposed `gae-world-gen` skill. Plan only. → see `gae-geometry-native-autoencoder-skill.md.AGENTS.md` |
| `gemini-transcribe-vs-soniox-hungarian.md` | Measurement spike (2026-12-11). Gemini Transcribe 1 / Live 1 vs Soniox v6 on Hungarian meetings. Batch text ~tie, Gemini better diarization (≤15-min cap); Live finalises only at VAD end → 9–25 s p50 final vs Soniox 3.5–4.3 s. Keep Soniox default. No impl. → see `gemini-transcribe-vs-soniox-hungarian.md.AGENTS.md` |
| `grammar-backend-architecture.md` | ADR. Composer "writing" backend: LanguageTool (Java, ~25 ms, offline, deterministic,… → see `grammar-backend-architecture.md.AGENTS.md` |
| `headroom-pi-integration.md` | Maps Headroom (local context-compression layer, shrinks tool outputs/logs/RAG before LLM,… → see `headroom-pi-integration.md.AGENTS.md` |
| `hermes-memory-pressure-kb-archive.md` | Decrease pi-hermes-memory pressure + keep most-relevant entries via a kb-indexed cold… → see `hermes-memory-pressure-kb-archive.md.AGENTS.md` |
| `ideogram-4.5-video-production.md` | Research + integration plan. Ideogram 4.5 (2026-09-30, precise multi-turn image edit + T2I, hosted API) →… → see `ideogram-4.5-video-production.md.AGENTS.md` |
| `ideogram-4.6-local-imagegen.md` | Research + feasibility spike + plan (2026-12-11). Ideogram 4.6 open-weight edit + T2I run locally as pluggable image provider beside nano-banana (Gemini default). Mac M-series fp8 viable single-image only (warm 70 s, cold 190 s, 39.6 GB peak); CUDA/ROCm/Windows untested. Plan: `packages/imagegen`, FastAPI resident sidecar on 127.0.0.1, Gemini stays default. No impl. → see `ideogram-4.6-local-imagegen.md.AGENTS.md` |
| `inspatio-world-1.5-video-production.md` | Research + skill plan. InSpatio-World 1.5 (arXiv 2604.07209, camera-controllable 4D world model) → see `inspatio-world-1.5-video-production.md.AGENTS.md` |
| `kb-search-retrieval-quality-investigation.md` | Diagnose `kb_search` "sometimes similar, but unrelevant records" — feeds openspec… → see `kb-search-retrieval-quality-investigation.md.AGENTS.md` |
| `kb-search-system-one-rerank.md` | No impl. System One `Choice`/`Noul` rerank + lane router for `kb_search`; union design… → see `kb-search-system-one-rerank.md.AGENTS.md` |
| `lora-dataset-from-pi-logs.md` | Research doc. Turns repo pi session JSONL logs into SFT dataset for LoRA adaptation of ~1T-param base model;… → see `lora-dataset-from-pi-logs.md.AGENTS.md` |
| `marketing-site-static-rewrite.md` | Impl record. `site/` dropped Astro 5 + Tailwind + Preact + MDX for one hand-written static page. → see `marketing-site-static-rewrite.md.AGENTS.md` |
| `ming-image-design-skill.md` | Local-runnable Ming image/design model → pi `ming-design` skill; web + slides consumers. → see `ming-image-design-skill.md.AGENTS.md` |
| `mira-scene-deck3d.md` | Explore-only. Mira-Scene (arXiv 2609.23796) single-image→3D scene for deck3d… → see `mira-scene-deck3d.md.AGENTS.md` |
| `mobile-app-bubblewrap-vs-capacitor.md` | Explore-only. Mobile app: Bubblewrap vs Capacitor; verdict native Kotlin host. → see `mobile-app-bubblewrap-vs-capacitor.md.AGENTS.md` |
| `native-rewrite-go-rust-candidates.md` | No impl. Go/Rust rewrite candidates. Verdict: not yet — bottleneck spawn/IO/polling, not CPU. → see `native-rewrite-go-rust-candidates.md.AGENTS.md` |
| `needle-desktop-control.md` | Explore → OpenSpec `desktop-tape-replayer`. Needle 2/3 as intent router for agent-desktop (eval 75/82, held-out pending); desktape port = rewrite over Cua Driver MCP. → see `research/needle-desktop-control.md.AGENTS.md` |
| `neutral-shell-deploy-and-pairing-durability.md` | Explore-only. Test shell pi-dashboard.dev/app/: no release needed… → see `neutral-shell-deploy-and-pairing-durability.md.AGENTS.md` |
| `oci-cwd-delegation.md` | No impl. OCI image from CWD (crane/oras/umoci/buildah,… → see `oci-cwd-delegation.md.AGENTS.md` |
| `omp-agent-parallel-support.md` | No impl. Parallel pi+omp agents, per-session selectable, both… → see `omp-agent-parallel-support.md.AGENTS.md` |
| `open-design-integration.md` | Research / pre-planning, no impl. Maps Open Design (design product, `od mcp`, design systems, native pi runtime) → plugin-managed install + dashboard model-proxy credential reuse; recommends external product, no vendor → see `open-design-integration.md.AGENTS.md` |
| `openspec-apply-checkbox-granularity.md` | No impl. OpenSpec apply batches `tasks.md` ticks per phase. → see `openspec-apply-checkbox-granularity.md.AGENTS.md` |
| `oh-my-pi-feature-adaptation.md` | omp (oh-my-pi, pi-mono fork) → pi-dashboard feature adaptation. → see `oh-my-pi-feature-adaptation.md.AGENTS.md` |
| `ovis-omni-embedding-kb-eval.md` | Local feasibility of `ATH-MaaS/Ovis-Omni-Embedding-3B` (omni embedding, not chat) + 3-question kb retrieval eval plan. → see `ovis-omni-embedding-kb-eval.md.AGENTS.md` |
| `pami-text-to-hoi-motion.md` | → see `pami-text-to-hoi-motion.md.AGENTS.md` |
| `phonon-2-hungarian-asr-eval.md` | Phonon-2 (Fermion Research, English-only QAT compression of `parakeet-tdt-0.6b-v3`) for Hungarian… → see `phonon-2-hungarian-asr-eval.md.AGENTS.md` |
| `pi-bolt-aot-runtime-spike.md` | No impl. Pi-Bolt (AOT pi v1.3.0 fork): opt-in, not default; 5 integration breaks; server NOT via AOT. → see `pi-bolt-aot-runtime-spike.md.AGENTS.md` |
| `pixelumm-video-production.md` | NVIDIA PixelUMM (arXiv 2609.38597, encoder-free pixel-space UMM, 15.2B, Qwen3-8B MoT) ×… → see `pixelumm-video-production.md.AGENTS.md` |
| `point2part-mesh-part-editor.md` | No impl. Point2Part (arXiv 2609.38180, CMU) point-prompted 3D part partition → 3D mesh editor… → see `point2part-mesh-part-editor.md.AGENTS.md` |
| `querymt-agent-backend.md` | No impl. Can query.mt (`qmtcode`) replace pi under dashboard?… → see `querymt-agent-backend.md.AGENTS.md` |
| `qwen-audio-and-omni-models.md` | Qwen cloud audio/omni landscape + measured transcription test. → see `qwen-audio-and-omni-models.md.AGENTS.md` |
| `remote-worker-delegation.md` | Explore-mode, spike S1–S8 done, no impl. Adapt cloudroom model: `pi-dashboard-worker` daemon per machine, outbound WS, git-bundle delta transport, YOLO containers. Includes t3code credential-delegation prior art + adoption table (rows 1–5 in OpenSpec changes, not implemented). → see `remote-worker-delegation.md.AGENTS.md` |
| `reverse-engineering-for-rebuild.md` | Web research: code→spec→clean-room rebuild (MirrorCode, AgentModernize, Reversa,… → see `reverse-engineering-for-rebuild.md.AGENTS.md` |
| `reverse-engineering-gap-analysis.md` | Gap matrix: `reverse-spec-from-code` vs greenfield vs rebuild target; nobody verifies… → see `reverse-engineering-gap-analysis.md.AGENTS.md` |
| `reverse-spec-from-code-session.md` | Method playbook. HOW `reverse-spec-from-code` skill + 102-spec backfill built in one pi session. → see `reverse-spec-from-code-session.md.AGENTS.md` |
| `reverse-spec-from-code.md` | `reverse-spec-from-code` skill prompt tuning + generator-model-loss experiment. → see `reverse-spec-from-code.md.AGENTS.md` |
| `rust-rune-port-feasibility.md` | Explore-only, no impl. Status: CLOSED (verdict: no full port). Rune client port + Rust server/plugin port feasibility; Rune island spike + napi-rs hot paths only. → see `rust-rune-port-feasibility.md.AGENTS.md` |
| `self-improvement-memory-adaptation.md` | Research snapshot; follow-up change `add-self-improvement-memory` (design.md authoritative). → see `self-improvement-memory-adaptation.md.AGENTS.md` |
| `session-derived-taste-learning.md` | Taste-learning vs CommandCode. Verdict: DO NOT BUILD. → see `session-derived-taste-learning.md.AGENTS.md` |
| `session-guideline-fast-vs-research-ab.md` | A/B test — @fast vs @research model for SessionGuideline subagent. N=1 input session 019f8680. → see `session-guideline-fast-vs-research-ab.md.AGENTS.md` |
| `site-3d-background-field.md` | Ribbon vs fleet. Extruded ribbons read 3D; lean+Z-stagger sells depth; shared scene, no stacked canvases; opacity cap 0.58/0.42. A11y + session-hazard lessons. |
| `skill-search-retrieval.md` | On-demand skill retrieval: `skill_search` replaces `<available_skills>` index. −40% request (−88K chars/turn); −3 @1 / −8 @3 recall. Embeddings rejected. → see `skill-search-retrieval.md.AGENTS.md` |
| `sub1b-stt-diarization-benchmark.md` | Sub-1B open-source STT+diarization benchmark. 4 engines: MOSS-Transcribe-Diarize 0.9B Q5_K GGUF ~1x RT local… → see `sub1b-stt-diarization-benchmark.md.AGENTS.md` |
| `test-suite-performance.md` | WHY `npm test` takes 12 min: 728.81s wall / 1456 files, 3547 worker-s ÷ 8 workers… → see `test-suite-performance.md.AGENTS.md` |
| `t3code-feature-adaptation.md` | t3code (multi-provider web GUI wrapping Codex/Claude/Cursor/OpenCode) → pi-dashboard… → see `t3code-feature-adaptation.md.AGENTS.md` |
| `trusted-types-enforce-results.md` | Research results 2026-10-22. Trusted Types `enforce` run: X6/F1/F2/F3/F6/P1 0 violations; EML `srcDoc`… → see `trusted-types-enforce-results.md.AGENTS.md` |
| `trusted-types-spike.md` | Spike, no impl. Trusted Types vs client XSS: partial (string DOM sinks, 11 sites); OIDC `javascript:` bug Phase 0. → see `trusted-types-spike.md.AGENTS.md` |
| `typesafe-system-one-decision-points.md` | No impl. TypeSafe `jev` (System One) `Choice`/`Score`/`Noul`… → see `typesafe-system-one-decision-points.md.AGENTS.md` |
| `understand-anything-integration.md` | Adapt Egonex-AI/Understand-Anything (MIT; turns any codebase/docs into interactive… → see `understand-anything-integration.md.AGENTS.md` |
| `unified-context-manager-exploration.md` | Explore-only. Status: exploration in progress; supersedes… → see `unified-context-manager-exploration.md.AGENTS.md` |
| `user-browser-in-editor-view.md` | Explore-mode research record. `user_browser` tool: agent drives browser, page renders in dashboard editor… → see `user-browser-in-editor-view.md.AGENTS.md` |
| `video-upscaling-dossier.md` | Research, verified 2026-10-04 (§12 log). Low-res draft → one-step refine for video-production: SoL-Refiner… → see `video-upscaling-dossier.md.AGENTS.md` |
| `voice-personality-intent-inference.md` | Voice → personality / affect / purchase intent literature + method taxonomy. → see `voice-personality-intent-inference.md.AGENTS.md` |
| `webgl-field-and-glass-bands.md` | Impl record. pi-dashboard.dev visual system: `site/field.js` WebGL slab field + `site/index.html`… → see `webgl-field-and-glass-bands.md.AGENTS.md` |
