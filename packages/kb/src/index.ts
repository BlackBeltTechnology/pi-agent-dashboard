// Public API barrel for @blackbelt-technology/pi-dashboard-kb (Phase 1 slice).

export type { AdocChunkInput, AdocParseResult } from "./adoc-chunker.js";
export { chunkAsciiDoc, extractXrefs, NEGATED } from "./adoc-chunker.js";
export type { ChunkInput, ParseResult } from "./chunker.js";
export { chunkMarkdown } from "./chunker.js";
export type { DoctrineConfig, EmbedUnit, ForgeKind, FrontmatterConfig, GitConfig, GuardMode, IndexGateConfig, KbConfig, OmniConfig, RankingConfig, ReadDisciplineConfig, ResolvedConfig, SourceConfig } from "./config.js";
export { DEFAULTS, frontmatterConfigHash, indexOptionsFromConfig, indexOptionsHash, loadConfig, validateConfig } from "./config.js";
export type { AgentsEntry, DoxInitPlan, DoxIssue, DoxLintResult } from "./dox.js";
export { agentsChain, doxInit, doxLint, fallbackManifest, parseRowPaths, resolveRowPath } from "./dox.js";
export type { Decision, ResolveReport, ResolveRowRef, ResolveSkipReason } from "./dox-triage.js";
export { ackTargets, applyDecisions, buildWorkItems, parseRows, replaceRowPurpose, resolveDecisions } from "./dox-triage.js";
export type { EmbedReport, EmbedUnitsOpts, UnitRec } from "./embed.js";
export { embedUnits, EmbedRunError, enumerateUnits } from "./embed.js";
export type { EmbedFailureKind, EmbedItem, EmbedModality, Embedder, EmbedderHealth, EmbedRequest, EmbedResult, EmbedWindow, HttpEmbedderOpts, SidecarInfo } from "./embedder.js";
export { embedderFromConfig, EmbedderError, HttpEmbedder, omniStateDir, sidecarConfigHash } from "./embedder.js";
export type { DenseFallbackReason, DenseStatus, HybridResult } from "./hybrid.js";
export { fallbackCounter, formatDenseStatus, hybridSearch, resetFallbackCounter, toDenseCandidates } from "./hybrid.js";
export type { FetchResult, FetchRoot, FetchStore, RenderedFetch } from "./fetch-resolve.js";
export { buildFetchRoots, renderFetch, resolveFetch } from "./fetch-resolve.js";
export type { FacetKeyConfig, FmValue, ParsedFrontmatter, PropertyRow } from "./frontmatter.js";
export { buildMeta, buildProperties, DEFAULT_FACET_KEYS, DEFAULT_SEARCHABLE_KEYS, parseFrontmatter, strictDate, strictNumber } from "./frontmatter.js";
export type { ForgeAdapter, ForgeItem, ForgePage, GitCounts, GitCountsOptions, GitKind, GitResult, GitScopeDeps, GitScopeOptions, GitSearchOptions } from "./git-scope/index.js";
export { createGitScope, GitScope } from "./git-scope/index.js";
export { beginForcedSource, runningEngine, sourceGateIsStale, stampPass, stampSource } from "./index-gate.js";
export type { AtomicIndexSource, InstallDeps, InstallResult, RunIndexAtomicOpts } from "./index-run.js";
export { BUILDING_LINE, installIndex, isFirstIndexLive, makeHeartbeat, removeKbIndex, runIndexAtomic, sweepOrphanTemps } from "./index-run.js";
export type { IndexOptions, IndexSource, IndexStats } from "./indexer.js";
export { headingNodeName, indexSource, KbIndexAborted, reindexSelected } from "./indexer.js";
export type { InitOptions, InitResult } from "./init.js";
export { kbInit } from "./init.js";
export type { OntologySnapshot } from "./ontology.js";
export { loadOntology, Ontology } from "./ontology.js";
export { promoteTerm, rejectTerm, resumePendingPromotion } from "./ontology-promote.js";
export type { CountsRequest, FetchRequest, NeighborsRead, NeighborsRequest, QueryRequest, SearchRequest } from "./query-worker-entry.js";
export { runQuery } from "./query-worker-entry.js";
export type { QueryOutcome, QueryWorkerHost, QueryWorkerHostOptions } from "./query-worker-host.js";
export { createQueryWorkerHost, queryWorkerHost, setQueryWorkerHost } from "./query-worker-host.js";
export type { RenderOpts } from "./render.js";
export { renderHits } from "./render.js";
export type { SearchOptsOverrides } from "./search-opts.js";
export { searchOptsFromConfig } from "./search-opts.js";
export type { MainCheckout, SeedOptions, SeedSkipReason } from "./seed.js";
export { findMainCheckout, seedOptionsFromConfig } from "./seed.js";
export type { KbSourceKind, ResolveCtx, ResolvedSource, SourceResolver } from "./sources.js";
export { classifyRef, KbUntrustedSourceError, resolveAll, resolverFor, sourceIdentity } from "./sources.js";
export { SCHEMA_VERSION, SqliteFtsStore } from "./sqlite-store.js";
export type { AckRecord, StalenessFile, StalenessLockOptions } from "./staleness.js";
export {
  acquireStalenessLock,
  readStaleness,
  STALENESS_VERSION,
  StalenessLockTimeoutError,
  stalenessVersionOnDisk,
  withStalenessLock,
  writeStalenessFile,
} from "./staleness.js";
// The Access review surface (change: add-access-grants-and-review) needs the
// trust store's revoke + displayable listing. Exported from the package ROOT
// because kb's `exports` map exposes only "." — a `/trust.js` subpath import
// does not resolve.
export {
  canonicalSource,
  isTrusted,
  listTrustedSources,
  recordTrust,
  revokeTrust,
  revokeTrustByHash,
  sourceHash,
  sourceSubject,
} from "./trust.js";
export type { SqliteVectorStoreOpts, VectorFilter, VectorHit, VectorKey, VectorMeta, VectorRecord, VectorStore, VectorUnit } from "./vector-store.js";
export { SqliteVectorStore, VectorPlaneError, vecDbPath } from "./vector-store.js";
export type {
  Chunk,
  DenseCandidate,
  DocType,
  FileState,
  Filter,
  GraphEdge,
  GraphNode,
  HitVerdict,
  KbEdgeDecl,
  KbHit,
  KbStore,
  OmniSearchOpts,
  SearchOpts,
  StorePropertyRow,
  VerdictCounts,
  VerdictLabel,
} from "./types.js";
export type { EnrichCtx, VerdictFs } from "./verdict.js";
export { COVERAGE_CAP_BYTES, enrichHits, HASH_CAP_BYTES, SUBJECT_CAP } from "./verdict.js";
