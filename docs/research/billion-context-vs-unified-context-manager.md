# Billion-Context vs Unified Context Manager — Research Dossier

> Status: research / pre-planning (explore mode output, no implementation).
> Goal: does https://github.com/ranxianglei/billion-context have features the unified context manager plan does not support?
> Date: 2026-12-07.
> Sources: §10.

---

## 1. Question + verdict

- Question: does billion-context have features the unified context manager plan does not support?
- "Unified context manager" = umbrella `openspec/changes/unify-context-manager` (proposal.md, design.md D1–D14) + phase changes `context-manager-kernel` (phase 1) and `context-manager-blackhole-fork` (phase 2a).
- Verdict: **yes**. Overlap narrow: in-session compaction only (phase 2a).
- On compaction plane: billion-context has several features plan lacks.
- Other planes (lessons, cue delivery, cross-session memory, docs/code/web/git index, lesson miner): billion-context has nothing.
- Prior dossier `docs/research/unified-context-manager-exploration.md` never evaluated billion-context or `acp-kernel`.
- Grep `billion-context|acp-kernel` over `docs/` and active `openspec/changes/`: no hits.
- Archive hit: `openspec/changes/archive/2026-08-20-lazy-load-session-history/proposal.md` cites issue #521 — dashboard user running long sessions with `billion-context-pi`; full-transcript replay too slow. Second mention: `openspec/changes/archive/2026-08-25-add-tail-only-replay-window/proposal.md`.
- Meaning: dashboard users already combine the two. Not a feature evaluation.
- Inference (not tested): their README FAQ says compression never shrinks client's own conversation file; long billion-context sessions therefore grow pi session JSONL unbounded, which is the replay cost #521 reported.
- Status: **parked**. Owner addresses later. No decision taken.

## 2. What billion-context is (snapshot)

Snapshot facts:

- Examined at commit `4084018dc356dd5b5b5120ab9f21cda4bb7c72ff` (2026-12-08).
- npm `billion-context` 0.1.219. Bundled `kernel/` = `acp-kernel` 0.0.226.
- Context-compression proxy. Sits between agent and model API.
- Rewrites Anthropic, OpenAI chat, and OpenAI Responses streams.

### 2.1 Install + clients

- Three install modes: native plugin (`bili plugin install <client>`), launcher (`bili <client>`), URL prefix (`/bili/`).
- Clients: pi, opencode, omp, dsh, kimi, hermes, zcode, claude, codex, more.
- Closed clients: cert-MITM.

### 2.2 Kernel

- Path `kernel/` (`acp-kernel`). License MIT. Zero runtime deps (`dependencies`, `peerDependencies` empty).
- Size: ~25.8k LOC in `kernel/src` (25,849 lines counted at this commit). Paper says ~10k.
- API per paper: `processTurn(state, messages, config) → (state', rendered, effects)`.
- Host owns model I/O and tool dispatch. Kernel owns context bookkeeping.
- Per-turn pipeline (paper §3.1): `assign-refs` → `sync-blocks` → `merge-blocks` → `prune` → `filter` → `hide-compress-calls` → `nudge-inject` → `emergency-truncate` → `render-refs`.

### 2.3 Model-facing tools (4)

- `compress`: fold message range into summary.
- `decompress`: restore folded range.
- `search_context`: keyword search over summaries + visible messages.
- `acp_status`: context-usage overview + compressible ranges.

### 2.4 Blocks + lineage

- `CompressionBlock`: tier 1/2/3, `directMessageIds`, `effectiveMessageIds`, `directBlockIds`, generation young/old, `active`.
- Tier-1 folds message ranges. Tier-2 folds blocks. Tier-3 folds tier-2.
- Lineage survives re-compression.
- Stable per-message ref ids `mNNNNN` rendered into context. Ranges, lineage, decompress address by ref.

### 2.5 Incremental + cache

- Each round folds only content added since last compression.
- Window append-only. Folding deactivates a range.
- Claimed effect: provider prefix cache never invalidates.
- `decompress-to-file`: writes full source text to filesystem, not into context. Preserves cache prefix.
- Cache tooling: `/acp-cache` hit-rate ledger, miss attribution (TTL expiry, model switch, bug, other).
- `cacheKeepalive`: idle-period replay of last request, `max_tokens=1`, Anthropic wire, off by default.

### 2.6 Trigger

- Growth-gated nudge.
- Fires when: context > floor fraction of window (default ≈0.45) AND context grew past gate since last compression (`compress.nudgeGrowthTokens`, default ~50K; effective floor 22.5K).
- Nudge lists candidate ranges with real sizes.
- Nudge withholds fill ratio on purpose.
- Model may refuse.

### 2.7 Doctrine

- Compression rules resident in system prompt.
- Criterion: compress iff content no longer needed by current task step.
- KEEP-verbatim / DROP classes. Priority order.
- Versioned with kernel. Layered host overrides + prompt packs (`kernel/src/packs.ts`).
- Protected zones enforced in kernel filter stage, not prompt: compress calls, recent zone, first and last user message.

### 2.8 Backstops

- Preflight compress when input alone exceeds window.
- Emergency-truncate.
- Tool-result truncation (`kernel/src/truncate-tools.ts`).

### 2.9 Sessions + children

- Session identity keyed on client-supplied conversation id.
- Bare pi sends none → anonymous prefix affinity. History must reproduce stored chain byte-exactly from position 0 (`src/prefix-affinity.ts`).
- Child sessions: `derivedFrom` link. `decompress` / `search_context` fall back along parent chain (depth cap 8). Nothing copied.

### 2.10 pi extras

- Built-in subagents: `acp_delegate`, `acp_delegate_wait`, `acp_delegate_cancel`. Disable: `"pi": {"subagents": false}`.
- Stands down when `pi-subagents` installed.

### 2.11 Other

- `compress.externalSummary`: opt-in chain of separate models for summaries. Process-wide queue, `concurrency` default 4.
- Output-side steering (`kernel/src/output-steering.ts`): verbosity L0–L4, clamp-only effort routing.
- Image billing / rescale / token cap.
- Codex native-compaction interception (`codexCompact`).
- Web UI session page.

### 2.12 Their claims (NOT reproduced by us)

- 4.5 months, 174,327 model calls, 18.76B cumulative input tokens.
- Zero window violations on 204,800-token models.
- 96–99% prefix-cache hit rate in healthy sessions.
- Benchmark page in their repo (`benchmarks/third-party-1500/`):
  - ContextBench 0.3097 Utilized F1.
  - LongMemEval-S 79.20% vs 62.60% best RAG.
- Paper self-published in `paper/`.

### 2.13 Their own measured limit (paper §3.7)

- Models do not spontaneously use recovery tools. Recovery works only when explicitly instructed.
- 22% of effective compressions (23 of 103, five-day window) happened without a nudge.

### 2.14 Status conflict

- README "Status": early, tested against mocks, real-model integration testing next.
- Conflicts with paper's production claims. Unresolved.

## 3. What the unified plan does on the same plane

- D3 (`openspec/changes/unify-context-manager/design.md`): harness-owned compaction.
- Trigger: `turn_end` (mid-run) / `agent_before_settle` (end of run). Fires when threshold holds and no tool call unpaired.
- Handler returns `CompactionEntryDraft` built from blackhole deterministic summary (forked pi-blackhole v0.5.20, `src/core` + `src/extract`).
- `session_before_compact` (manual + overflow) uses same builder.
- Gates (`context-manager-blackhole-fork/specs/boundary-compaction/spec.md`):
  - `autoCompactThreshold(config, model)`.
  - At most one compaction per boundary. No back-to-back compaction.
  - Retry backoff. `skipForProviders`.
  - `midRunCompaction`: `off|resume|pause`.
- blackhole `context` hook replays append-only segments via `projectAppendOnlyContext` (`src/core/compaction-chain.ts`).
- Observational memory workers (observer / reflector / dropper) stay.
- `recall` tool keeps upstream behaviour: `#N` expansion, `#N:path`, `#N:text` drill-down.
- Model-facing tool surface (D6): `context_search`, `context_get`, `lesson`, `skill_manage`. No `compress` / `decompress` tool.
- D2: pinned injection tier byte-stable to keep provider prompt cache warm.

Stance difference:

- billion-context: model decides when and what to fold (tools + nudge).
- Plan: harness decides (threshold + deterministic summary).

```mermaid
flowchart LR
  subgraph BC["billion-context: model-driven"]
    direction TB
    B1["growth-gated nudge<br/>floor ≈0.45 window + growth gate"] --> B2["model calls compress(range)<br/>may refuse"]
    B2 --> B3["kernel folds range<br/>mNNNNN refs kept"]
    B3 --> B1
  end
  subgraph UP["unified plan: harness-driven"]
    direction TB
    U1["turn_end / agent_before_settle"] --> U2{"autoCompactThreshold met<br/>and no unpaired tool call?"}
    U2 -- yes --> U3["blackhole deterministic summary"]
    U3 --> U4["CompactionEntryDraft"]
  end
```

## 4. Gap matrix

| # | billion-context feature | unified plan today | gap |
|---|---|---|---|
| 1 | Model-facing `compress` tool; model picks range, may refuse mid-task | Threshold-gated, harness-owned; four tools only | Yes, by design |
| 2 | Tiered blocks (tier 1→2→3) with lineage; each piece folded once | One `compaction` entry per boundary; no tiering in specs | Yes |
| 3 | `decompress` restores folded range into context, or to file to protect cache prefix | `recall` `#N` / `#N:text` returns originals as tool result; nothing re-activated | Partial |
| 4 | Stable per-message ref ids rendered into context (`mNNNNN`) | `recall` uses `#N` indices, not shown on live messages | Yes |
| 5 | Growth-gated nudge with candidate ranges + sizes, fill ratio hidden | None | Yes (depends on 1) |
| 6 | Versioned compression doctrine (keep/drop rules), override layers, prompt packs | Summary builder is code, not prompt surface | Yes (depends on 1) |
| 7 | `acp_status`: model-facing composition breakdown + compressible ranges | Context usage bar and `/context` are human-facing | Yes |
| 8 | Cache-miss attribution (`/acp-cache`) | Token stats record `cacheRead` / `cacheWrite` (`token-stats-pipeline`); no attribution | Yes |
| 9 | Child sessions fall back along parent chain for search/decompress, nothing copied | Subagent children get copied parent snapshot (`pi-dashboard-subagents` `inheritContext`) and pi's own auto-compaction | Partial |
| 10 | Output-side steering (verbosity levels, effort clamp) | Nothing | Yes, different problem |
| 11 | Compaction-quality evaluation (retention metric, recall probes, LongMemEval / ContextBench / MemoryAgentBench) | kb retrieval eval (`packages/kb/eval`) and memory-eval spikes only | Yes |

Note: gap 8 matters most. D2 makes pinned tier byte-stable for cache warmth. Nothing in plan measures whether cache stays warm.

## 5. Not gaps

Covered elsewhere:

- Cache keepalive → pi core cache warming, `cache_warming_decision` event.
- Image rescale → `image-fit-extension`.
- Built-in subagents → `pi-dashboard-subagents`.
- Web UI → the dashboard.
- Overflow backstop → pi overflow compaction via `session_before_compact`.

Out of scope:

- Proxy itself: launchers, cert-MITM, wire-protocol rewriting, codex compact interception.
- Serving agents other than pi.

Reverse direction:

- billion-context has no lessons, cue delivery, cross-session memory, docs/code/web/git index.
- Single-session only.

## 6. Where evidence meets

- Their paper: models do not spontaneously use recovery tools.
- Matches our finding: voluntary memory use near zero. Deterministic harness injection works (`unified-context-manager-exploration.md` §7–§8).
- Implication: gap 3 weak as model-voluntary tool.
- Fits cue-delivery tier (D5) instead: harness restores folded range when model re-reads compacted content.
- Idea only. Not designed.

## 7. Options (no decision)

- **A. Borrow ideas.** Gaps 4, 7, 8, 11 as additions. D3 untouched.
- **B. Swap engine.** `acp-kernel` replaces blackhole compaction core. Reverses D3 and "deterministic compaction" decision. Changes phase 2a.
- **C. Run alongside.** Not viable:
  - Their README: two compressors on one history double-compress.
  - Native mode mutually exclusive with other compaction.
  - pi mode routes provider traffic through proxy.
  - Bare-pi prefix affinity needs byte-exact history replay. `context`-hook rewrite would break it. Inference from their docs, not tested.

## 8. Not verified / risks

- Read: their README, paper, `docs/configuration.md`, `docs/technical-notes.md` sections.
- Did NOT read their code paths. Nothing run or benchmarked.
- All performance numbers = their own claims. "Third-party" benchmark lives in their repo.
- Did NOT open blackhole source. Its compaction chain has append-only projection; may already cover part of gap 2.
- Did not verify kernel `/context` command output. Gap 7 may be smaller.
- Licence: proxy repo = MIT + one attribution term (product must credit billion-context with link).
- `kernel/LICENSE` head reads plain MIT. End of file not checked for same term.
- Churn: kernel 0.0.226, proxy 0.1.219, `CHANGELOG.md` ~332 KB. High maintenance cost for any fork.
- `kernel/PROVENANCE.md`: kernel = clean-room split from `opencode-acp`. `opencode-acp` DCP-derived files were AGPL. Bucket-B files "reimplemented in fresh expression". Provenance claim not audited by us.
- Date note: snapshot commit stamped 2026-12-08 01:08 +0800 = 2026-12-07 18:08 +0100. Timezone offset only, no conflict with dossier date.

## 9. Open questions for later

- Borrow harness-compatible ideas (4, 7, 8, 11) or reopen D3?
- Does blackhole's compaction chain already give incremental, cache-stable folding (gap 2)?
- Can cache-miss attribution be built from existing `cacheRead` / `cacheWrite` stats without a proxy?
- Does a compaction-quality eval belong in phase 2a's test plan or in its own change?

## 10. Sources

- https://github.com/ranxianglei/billion-context:
  - `README.md`.
  - `paper/model-driven-incremental-hierarchical-compression-…md` §3–§4.
  - `docs/configuration.md`, `docs/technical-notes.md`.
  - `kernel/`.
- `openspec/changes/unify-context-manager/proposal.md`, `design.md` (D2, D3, D6).
- `openspec/changes/context-manager-blackhole-fork/proposal.md`, `specs/boundary-compaction/spec.md`, `specs/observational-memory/spec.md`.
- `docs/research/unified-context-manager-exploration.md`.
