# Design — Tier-2 LLM semantic-annotation plane

## 1. The invariant this design exists to protect

`markdown-knowledge-base` states, in every KG scenario:

> **"No LLM extraction SHALL be performed."** *(the indexer builds the graph)*

That is a property of the **indexer**, not of the whole system. This design keeps
it literally true by placing the LLM on the far side of a hard seam:

```
 ┌──────────────────────────────────────────────────────────────────────┐
 │  ENRICHMENT PLANE   (LLM · write-time · opt-in · batched · @fast)      │
 │                                                                        │
 │   doc body ──► @fast subagent ──► candidate {entities, relations}      │
 │      ▲          constrained by ontology whitelist  │                   │
 │      │                                             ▼                   │
 │      │              deterministic VALIDATOR (no LLM):                  │
 │      │              normalize alias · ids parse? · ALL → proposed      │
 │      │              unknown vocab also mirrored to review-queue        │
 │      │                                             │                   │
 │      └──────────────── merge-preserving write ─────┼──────────────►    │
 └────────────────────────────────────────────────────┼──────────────────┘
                                                       ▼
                       ╔══════════════════════════════════════╗
                       ║  frontmatter `kb:` block             ║  ◄─ THE CONTRACT
                       ║  git-tracked · diffable · reviewable  ║     (HUMAN approve
                       ╚══════════════════════════════════════╝      flips status)
                                                       │
 ┌──────────────────────────────────────────────────────┼─────────────────┐
 │  INDEXING PLANE   (deterministic · zero-LLM · unchanged invariant)      │
 │                                                        ▼                 │
 │   kb index ──► entity nodes + typed edges (EFFECTIVE=emitted, §10 D5)    │
 │               revalidates predicate · tier · domain/range per pass       │
 └─────────────────────────────────────────────────────────────────────────┘
```

Three properties fall out of putting the contract in frontmatter:

1. **Reviewable** — every LLM assertion lands `status: proposed` (inert). Only a
   human reviewer flips it to `approved` (`kb annotate approve`, per file or per
   term, or a hand edit); the flip is a git diff. Vocabulary validity never
   approves anything (§10 D5).
2. **Reproducible** — `kb index` stays deterministic; two runs over the same
   frontmatter yield the identical graph. Nondeterminism is quarantined to the
   write plane.
3. **Idempotent + cheap** — the annotator is hash-gated; cost scales with edits,
   not repo size.

Precedent in-repo: `migrate-runner.ts` already drives `@fast` subagent fan-out to
author `AGENTS.md` rows with a detect-don't-clobber discipline. The annotator is
the same shape aimed at frontmatter.

## 2. Graph model — near-free on the existing store

The store already accommodates this with almost no schema change:

- `GraphNode.type` union already includes `"entity"` (declared, unpopulated).
- `edges.rel` is a **TEXT** column; the only constraint is the TS union
  `"child_of" | "links_to" | "references" | "has_tag"`. Widen it to accept
  **CURIE predicates** (`kb:dependsOn`, `skos:broader`, …) and typed edges are
  storable with no migration.

Representation:

```
 entity node:  { type:"entity", name:"kb:Component/bridge", path:NULL }
 typed edge:   { src:(file|entity, name), dst:(file|entity, name), rel:"kb:dependsOn" }
 concept edge: { src:(entity,"skos:Concept/reconnection"), dst:(entity,"skos:Concept/transport"), rel:"skos:broader" }
```

Node `name` is a canonical **entity id** (grammar in §10 D4) so entities are
stable and joinable across files. Every kb-plane edge write resolves BOTH
endpoints by `(type, name)` — never by bare name (`addEdge` today does
`WHERE name=? LIMIT 1`, `sqlite-store.ts:464`, so a file node and an entity
with the same name would depend on insertion order; §10 D3). Entity nodes are
**path-less** (`path` NULL), keyed by `(entity, <id>)`, and live exactly as
long as at least one declaration row references them (§10 D3). Traversal reuses the existing recursive-CTE
`neighbors`/`backlinks`; an optional `--rel <curie>` filter scopes a traversal
to one predicate for reference-context expansion. `kb neighbors --rel` exists
today with a 4-value enum (`packages/kb/src/cli.ts:341`) and widens to CURIEs;
`backlinks` has no filter yet (`sqlite-store.ts:816`).

## 3. The `kb:` frontmatter block (machine-managed) — provenance schema

```yaml
---
title: Reconnection Protocol          # ── human-authored zone (LLM never touches)
tags: [transport]
kb:                                    # ── machine-managed zone ──────────────
  annotator:
    model: "@fast"
    ontologyVersion: "2025.1"
    contentHash: "sha256:7f3c…"        # hash of the BODY at annotation time
    annotatedAt: "2026-07-07T10:20:00Z"
  entities:
    - id: "kb:Component/bridge"
      type: "kb:Component"
      label: "bridge extension"
      status: proposed                 # REVIEW status: proposed | approved | rejected
      confidence: 0.91
      source: llm                      # llm | human | deterministic
      primary: true                    # optional: the file's primary concept (OKF type, §9.4)
    - id: "skos:Concept/reconnection"
      type: "skos:Concept"
      label: "reconnection"
      status: approved
      confidence: 0.95
      source: human                    # human-authored → survives regen
      pinned: true
  relations:                           # block style only — no flow maps (§10 D1)
    - subject: "<self>"
      predicate: "kb:dependsOn"
      object: "[[heartbeat]]"
      status: approved                 # a human approved it (kb annotate approve)
      confidence: 0.87
      source: llm
    - subject: "skos:Concept/reconnection"
      predicate: "skos:broader"
      object: "skos:Concept/transport"
      status: proposed                 # staged: inert until a human approves
      confidence: 0.62
      source: llm
---
```

Rules that make the block safe and maintainable:

- **Zoning.** Everything under `kb:` is machine-managed. Human frontmatter lives
  outside `kb:` and is never written by the annotator (the only top-level write
  is the opt-in, non-clobbering OKF `type` of §9.4). A human MAY hand-author an
  item *inside* `kb:` by setting `source: human` (optionally `pinned: true`);
  such items are never overwritten. A `source: human` item is an ordinary
  reviewed item (D5): it needs a predicate whose tier includes `llm`, and
  deterministic-tier predicates (`kb:anchoredTo`, `kb:changedBy`, …) are
  reachable only through the authorized paths — the Tier-1a indexer extractors
  and `source: deterministic` items in an authorized lesson file (D4).
- **`status` is REVIEW status only.** The annotator writes every `source: llm`
  item as `proposed`. Only a human reviewer sets `approved`/`rejected`.
  Whether an item reaches the graph is the *effective state* the indexer
  derives per pass from review status × vocabulary eligibility × tier ×
  domain/range × lesson authorization (truth table, §10 D5). Vocabulary
  eligibility is never stored in the file.
- **`source` + `pinned` + review decisions drive merge.** Regeneration replaces
  only `source: llm && !pinned` items, keeps review decisions keyed by item
  identity (§4), and never touches `source: human` or `source: deterministic`
  items.
- **`annotator` map** is present iff the block holds a `source: llm` item.
  Lesson blocks (`source: deterministic` only) carry none (§10 D4).

## 4. Regen protocol (thread #4) — idempotent, merge-preserving

```
 kb annotate <file>:
   body      = strip frontmatter(file)
   h         = sha256(body)
   if kb.annotator.contentHash == h
      && kb.annotator.ontologyVersion == currentOntologyVersion:
        SKIP  (no LLM call)                      ← idempotence / cost gate
   else:
        candidate = @fast(body, ontologyWhitelist)   ← the only LLM call
        validated = validate(candidate, ontology)     ← deterministic
        merged    = merge(existing kb.items, validated):
                        keep  source:human OR source:deterministic OR pinned  (verbatim)
                        keep  source:llm rejected items          (suppress re-proposal)
                        drop  other old source:llm && !pinned
                        add   validated, ALL status:proposed — except an item whose
                              identity matches a kept-approved one keeps `approved`
        write kb block with fresh {contentHash:h, ontologyVersion, annotatedAt}
        append unknown vocab → review-queue.jsonl (dedup by curie)
```

Item identity: entity = `(id, type)`; relation = `(subject, predicate, object)`.
A regenerated candidate equal to a `rejected` item is dropped (stays rejected);
equal to an `approved` llm item it keeps `approved` (the reviewer already said
yes to exactly this assertion). Every other candidate is `proposed`. The
annotator never writes `approved` for a new identity.

Write boundary: the writer replaces only the `kb:` subtree lines (or inserts
them before the closing fence when absent); every other frontmatter and body
byte is preserved, including the file's line endings (CRLF stays CRLF).

Determinism knobs on the single LLM call: **temperature 0**, fixed
**structured-output schema** (entities[]/relations[] with the fields above),
ontology whitelist injected into the prompt, body truncated/chunked
deterministically. Two annotate runs over unchanged content make **zero** LLM
calls (hash skip); the first run is the only nondeterministic step and its output
is frozen into the diff.

## 5. Ontology binding — open-world with a curation gate

Stores:

```
 packages/kb/ontology/schema-core.json   vendored subset of schema.org Types+Properties
 packages/kb/ontology/skos.json          SKOS Concept + broader/narrower/related
 .pi/dashboard/kb-ontology/ontology.json  { version, imports:[…], types:[curie…],
                                            predicates:[curie…], aliases:{alias→curie} }
 .pi/dashboard/kb-ontology/review-queue.jsonl   proposed vocab awaiting curation
```

Open-world flow (chosen over closed-world per exploration):

```
 annotator proposes "schema:isPartOf" (not yet in project ontology)
   → validator: item status=proposed (as EVERY llm item); unknown → mirror to review-queue
   → indexer: effective=staged → NO edge (inert)
 reviewer: kb annotate approve a.md       → a.md items status=approved (git diff)
   → indexer: effective=vocabulary-blocked (approved, but schema:isPartOf unknown) → NO edge
 curator:  kb ontology review              → curies + blocked/staged counts + example docs
           kb ontology promote schema:isPartOf → added to ontology.json, version bumps,
           TARGETED reindex of the (root,path) files citing it (§10 D2):
           vocabulary-blocked items become emitted; staged items stay staged;
           rejected items stay rejected — no LLM, no frontmatter rewrite, no full walk
           kb ontology reject <curie>       → stop-list; annotator told to stop proposing
```

Promotion changes vocabulary eligibility only. It never changes review status:
it unblocks exactly the *vocabulary-blocked* class (human-approved items whose
only failing check was an unknown CURIE), so curating vocabulary never
re-invokes the model and never approves an unreviewed assertion. `ontologyVersion` bumping on
promote/reject is what forces the next `kb annotate` to re-evaluate
(hash-gate second condition). The cost is accepted knowingly: a `reject`
(stop-list addition) also bumps the version, so the next `kb annotate` re-runs
the model over every annotated file — that re-run is what lets the annotator
replace `proposed` items that still use the now stop-listed term. It is
user-initiated only (never automatic) and bounded by `annotation.paths` and
`batchSize`; gating on a separate stop-list hash is deferred as an
optimisation.

Vocabulary fit for a docs KB: **SKOS first** (docs are about *concepts* with
broader/related structure — highest recall, cheapest nodes), **schema.org** for
the few concrete entity kinds actually tracked (Person=author,
SoftwareSourceCode=module, Organization). Do not import all 800+ schema.org types;
the vendored subset is curated to what a code/docs repo uses.

## 6. Failure modes + guardrails

| Risk | Guardrail |
|------|-----------|
| LLM invents entities → false graph context | every llm item staged `proposed`; human approval; emission revalidates vocab, tier, domain/range (§10 D5) |
| Known-vocabulary hallucination | known vocab is NOT approval: still staged until a human approves |
| Promotion launders unreviewed items | promote unblocks only the vocabulary-blocked (approved) class; staged/rejected unchanged |
| Ordinary doc forges deterministic edges | `source: deterministic` honoured only in authorized lesson roots (§10 D4) |
| Remote bundle injects Tier-1a edges onto project entity nodes | Tier-1a emitted only for filesystem sources inside the project tree (§10 D4) |
| Ontology and graph drift apart | frozen snapshot per writer, ontology hash in the source gate, durable promote checkpoint (§10 D2) |
| Bodies egress to a model without consent | per-file authorization (filesystem source, `annotation.paths`, not remote/lesson), §10 D7 |
| Non-determinism destabilizes the graph | LLM only in write plane; temp 0; frozen into git diff; indexer deterministic |
| Regen clobbers human intent | `source:human` / `pinned` preserved by merge |
| Open-world vocab sprawl / self-poisoning | proposed items inert; explicit promote gate; curation deterministic |
| Cost blow-up over large repos | hash-gate + changed-files-only + `@fast` + batch |
| Someone reads "no LLM extraction" and thinks we broke it | spec MODIFIED delta scopes the invariant to the indexer explicitly |

## 7. Open questions (for review, not blocking the proposal)

- **Confidence threshold** — *resolved by §10 D5*: there is no auto-approval.
  `minConfidence` only drops candidates below it before they are staged
  (default 0); it never approves.
- **Chunking long docs** for annotation: per-section (aligns with the chunker) vs
  whole-doc. Per-section gives finer entity anchoring but more LLM calls.
- **Subject identity** for cross-file entities — *resolved by §10 D3*: the node
  is the CURIE itself (path-less, no per-file attributes), so there is no writer
  to win; first-writer-wins was rejected because it is index-order dependent.
  A lightweight alias-resolution pass stays a follow-up if duplicate CURIEs
  appear.
- **RDF export** (`kb export --rdf` → Turtle/N-Triples) as a *view* for anyone
  who wants SPARQL, without running a triplestore — deferred follow-up, noted so
  the CURIE-shaped ids stay export-clean.
- **Sequencing** (see §8): should the deterministic Tier-1a edges
  (`changedBy`/`partOf`/`realizes`) ship as their own smaller, LLM-free change
  BEFORE this annotation plane? They need no model, no review queue, no trust
  gate — pure regex/structure over conventions the repo already follows
  (`See change:` ×1120, `packages/*` membership, openspec change→capability). It
  is an independent quick win that makes Tier-1 dramatically richer at zero token
  cost, and it de-risks this larger change by proving the typed-edge graph model
  first. Recommendation: extract Tier-1a as `add-kb-deterministic-provenance-edges`
  and land it first; this change then adds only the genuinely prose-latent layer.
- **Second producer of the `kb:` block (coordination with
  `unify-context-manager`, D4).** Lesson files (`<repo>/.pi/lessons/`,
  `~/.pi/agent/lessons/`) write the same §9.4 shape: top-level
  `type: kb:Lesson`, `kb.relations[]` over a closed predicate set
  (`kb:anchoredTo`, `kb:fixes`, `kb:supersedes`, `kb:decidedIn`, `kb:replacedBy`)
  with `source: deterministic`, objects taken from observed tool events. The
  lesson→path/symbol anchor is `kb:anchoredTo`, deliberately named apart from
  this change's `kb:about`, which stays the LLM-sourced `skos:Concept` edge
  (§10 D4). Lessons need no annotator run or review queue, so the indexer
  accepts `source: deterministic` edges over that closed set as graph truth —
  but only from authorized lesson roots and only under the closed
  subject/object rules of §10 D4 — and keeps the predicate vocabulary shared.
  Evidence to weigh before relying on prose-latent
  relations for retrieval: in the ontology ablation over 856 memory entries
  (research doc `docs/research/unified-context-manager-exploration.md` §19),
  an entity field plus an entity-overlap boost did not improve hit@5 (19/56 →
  17/56) or firing precision; measure annotation value on the Tier R eval
  (`packages/memory-eval`, shipped by `add-memory-eval-tier-r`, archived 2026-10-11)
  before making it a ranking signal.

## 8. Grounded ontology — corpus-derived, not a schema.org dump

A survey of the actual repo overturns the assumption that schema.org is central.
The entities are repo-native, and — critically — the **highest-volume relations
are already deterministic**, so the LLM plane shrinks to genuinely prose-latent
edges.

### 8.1 Extraction tiers (the key structural finding)

Each predicate declares a `source` = its extraction tier, so the pipeline routes
it correctly and never spends tokens on what a regex already knows:

```
 Tier-1a  regex / structure  (INDEXER emits, zero-LLM)      ~4000+ edges FREE
   kb:changedBy   ← `See change: <id>` → change:<id>      (1120 occurrences, 77 AGENTS.md)
   kb:partOf      ← REPO-relative path under packages/<x> → kb:Package/<x>  (28 packages)
   kb:realizes    ← FILE-LOCAL: each proposal.md's `### New/Modified Capabilities`
                    list, and each changes/<id>/specs/<cap>/spec.md by its own path,
                    declare change:<id> → kb:Capability/<cap> (owned per file, D3)
                    (591 archived changes · 367 capabilities · 2525 requirements)
   (references / child_of already exist)
   Scope: Tier-1a edges target shared, project-global entity nodes, so they are
   emitted only for files read from a FILESYSTEM source whose realpath lies
   inside the project working tree (the D4 lesson-authorization shape, minus
   the lesson-root test). A git/npm/https bundle — or any file outside the
   project tree — yields chunks and built-in edges but NO Tier-1a edge.

 Tier-2   prose  (ANNOTATOR → review → status:approved)
   kb:dependsOn(37) kb:owns(48) kb:feeds/consumedBy(34) kb:supersedes(replaces 85
   +supersedes 14) kb:derivedFrom(77) kb:extends(17)
   skos:broader / skos:related / kb:about   ← the concept graph (highest-ROI slice)
```

### 8.2 Entity types — repo-native + minimal imports

schema.org contributes exactly TWO types; SKOS contributes the concept layer;
~80% is a `kb:` micro-vocabulary. Do NOT import the full schema.org catalog.

```
 kb:Component   session/dashboard/server/bridge/client/extension/flow/wizard/…
 kb:Package     packages/*   ⊑ schema:SoftwareSourceCode   (the one real schema.org fit)
 kb:Change      an OpenSpec change            kb:Capability   kb:Requirement
 skos:Concept   a topic/theme docs are about
 schema:Person  author/architect  (rare — 2 `architect` frontmatter keys)
```

### 8.3 The vendored + project ontology (concrete)

```jsonc
{
  "version": "2025.1",
  "imports": ["skos", "schema-core"],   // schema-core = {SoftwareSourceCode, Person} ONLY
  "types": [
    "kb:Component", "kb:Package", "kb:Change",
    "kb:Capability", "kb:Requirement", "skos:Concept", "schema:Person",
    "kb:Lesson",
    // deterministic event-entity types (id prefixes, §10 D4)
    "kb:Path", "kb:Symbol", "kb:Command", "kb:Error", "kb:NpmPackage",
    "kb:EnvVar", "kb:Session"
  ],
  // domain/range: "*" = any endpoint; else a list of entity types and/or "file"
  // (a file endpoint: `<self>` or a `[[link]]`). Checked per item at emission.
  "predicates": {
    // Tier-1a DETERMINISTIC (indexer only; a kb: block item using these is invalid)
    "kb:changedBy": { "source": "regex:See change:",  "domain": ["file"],      "range": ["kb:Change"] },
    "kb:partOf":    { "source": "structure:path",     "domain": ["file"],      "range": ["kb:Package"] },
    "kb:realizes":  { "source": "structure:openspec", "domain": ["kb:Change"], "range": ["kb:Capability"] },
    // Tier-2 PROSE (annotator → staged → human approval)
    "kb:dependsOn": { "source": "llm", "domain": ["kb:Component", "file"], "range": ["kb:Component", "file"] },
    "kb:owns":      { "source": "llm", "domain": ["kb:Component", "file"], "range": "*" },
    "kb:feeds":     { "source": "llm", "domain": "*", "range": "*", "inverseOf": "kb:consumedBy" },
    "kb:supersedes":{ "source": ["llm", "deterministic:lesson"], "domain": "*", "range": "*" },
    "kb:derivedFrom":{ "source": "llm", "domain": "*", "range": "*" },
    "kb:extends":   { "source": "llm", "domain": "*", "range": "*" },
    "skos:broader": { "source": "llm", "domain": ["skos:Concept"], "range": ["skos:Concept"] },
    "skos:related": { "source": "llm", "domain": ["skos:Concept"], "range": ["skos:Concept"] },
    "kb:about":     { "source": "llm", "domain": "*", "range": ["skos:Concept"] },
    // DETERMINISTIC lesson set (written by the lesson writer, unify-context-manager D4;
    // `source: deterministic` items in AUTHORIZED lesson files only; the
    // per-predicate subject/object rules are closed and live in §10 D4, not here)
    "kb:anchoredTo":{ "source": "deterministic:lesson" },
    "kb:fixes":     { "source": "deterministic:lesson" },
    "kb:decidedIn": { "source": "deterministic:lesson" },
    "kb:replacedBy":{ "source": "deterministic:lesson" }
  },
  "aliases": {
    "replaces": "kb:supersedes", "supersede": "kb:supersedes",
    "consumed by": "kb:consumedBy", "drives": "kb:feeds",
    "depends on": "kb:dependsOn"
  }
}
```

Reserved, indexer-generated predicates — `kb:cites`, `kb:mentions`, `kb:type`,
`kb:identifiedAs` — are not in the ontology and are invalid in any `kb:` item.
The `part of` alias is dropped: `kb:partOf` is indexer-only, so an llm item
normalized to it would be tier-invalid anyway.

The `source` field is the routing key: `regex:*` / `structure:*` predicates are
emitted by the deterministic indexer (§8.1 Tier-1a); `llm` predicates flow
through the annotator + human review (§4–5, §10 D5); `deterministic:lesson`
predicates arrive pre-built in authorized lesson frontmatter
(`source: deterministic`) and are graph truth without review (§10 D4). The
indexer re-checks the tier on every item at emission: an item whose `source`
is not admitted by its predicate's tier emits nothing. One ontology, three extraction paths, no tokens
wasted on deterministic edges.

## 9. OKF alignment — conformant producer/consumer, typed graph as extension

Grounded in the real spec (`GoogleCloudPlatform/knowledge-catalog/okf/SPEC.md`,
OKF **v0.1 Draft**, 2026-06), not the announcement blog. OKF is the published
standardization of the LLM-wiki pattern this change independently converged on;
aligning to it buys portability + third-party tooling (e.g. Google's static graph
visualizer) at near-zero cost, because we are already ~90% OKF-shaped.

### 9.1 The entire OKF conformance contract (§9 of the spec)

A bundle is conformant iff:
1. every non-reserved `.md` has a **parseable YAML frontmatter block**,
2. every frontmatter block has a **non-empty `type`** field,
3. reserved files `index.md` (§6) and `log.md` (§7) follow their structure when
   present.

Standard (all optional except `type`): `type` (REQUIRED), `title`, `description`,
`resource` (canonical URI), `tags`, `timestamp` (ISO 8601). Type values are **not**
centrally registered; consumers MUST tolerate unknown types (treat as generic
concept). Consumers MUST tolerate broken links (not-yet-written knowledge).

### 9.2 The extension clause makes our typed graph legal OKF (the crux)

> OKF §Extensions: *"Producers MAY include any additional keys. Consumers SHOULD
> preserve unknown keys when round-tripping and SHOULD NOT reject documents with
> unrecognized fields."*

Therefore the entire `kb:` block (§3 — typed entities, typed relations, provenance)
is a **conformant OKF extension**. Non-OKF-aware consumers ignore it; our indexer
reads it. We are a strict superset: OKF-portable at the base, typed-graph-rich in
the extension. No capability is sacrificed to gain conformance.

### 9.3 Convergence map (grounded in the v0.1 spec)

```
 OUR DESIGN                         OKF v0.1                         RELATION
 frontmatter = plane contract       principle 2 (format is contract) identical
 Tier-2 annotator + review          reference "enrichment agent,     identical shape
                                     BQ pass + web pass"
 graph from markdown links          §"markdown links → a graph"       identical (already Tier-1)
 kb: entity `type` (CURIE)          required `type` field            ours = constrained subtype
 has_tag (tags) — already indexed    standard `tags` field            identical
 See change: provenance             `log.md` (§7)                     same intent, map/emit
 AGENTS.md tree / dir-level agents   `index.md` (§6)                   same intent
 typed predicates (dependsOn…)       untyped markdown links           OURS = extension superset
 §8 ontology                        "type not centrally registered"  ours = producer content-model
```

### 9.4 Frontmatter reconciliation (concrete — supersedes §3 field layout)

OKF requires only a non-empty top-level `type`; `tags`, `timestamp`, `title`
and `resource` are optional. The annotator therefore writes **at most one**
top-level key, and only through the explicit conversion `kb annotate --okf`:

- `type` is written **only when absent**, and only from the file's single
  `primary: true` entity whose effective state is `emitted` (human-approved,
  eligible, §10 D5). No such entity ⇒ nothing written; `kb okf lint` reports
  the file.
- `tags`, `timestamp`, `title`, `resource` and every other human key are
  **never** written or reordered. `tags` feeds `has_tag` and facets
  (`indexer.ts:296–318`); writing it from model output would change graph and
  facets before review.
- A present `type` (human-authored, any value) is never changed.

```yaml
---
type: kb:Component               # OKF-REQUIRED: human-authored, or written once by --okf
title: Reconnection Protocol     # human-owned (never written by the annotator)
tags: [transport]                # human-owned
kb:                              # OKF EXTENSION (unknown key — legal, ignored by others)
  annotator:
    model: "@fast"
    ontologyVersion: "2025.1"
    contentHash: "sha256:…"
  relations:                     # block style (no flow maps, §10 D1)
    - predicate: kb:dependsOn
      object: "[[heartbeat]]"
      status: approved           # set by a human reviewer
      source: llm
---
```

**Top-level `type` → graph (consumer side, deterministic).** Any file with a
non-empty top-level `type` value `v` gets one `kb:type` edge from its file node
to entity `t(v)`: `t(v) = v` when `v` matches the CURIE grammar
`^[a-z][a-z0-9]*:[A-Za-z][A-Za-z0-9_-]*$`, else `okf:` + percent-encoded `v`
(`guide` → `okf:guide`, `How To` → `okf:How%20To`). Type entities are
endpoint-typed `entity` nodes, so they never collide with a file, tag or
heading node of the same name (§10 D3). This is a new deterministic row, not
an annotation: it is outside the "files without `kb:` are unchanged" promise,
which covers only built-in rows (§10 D5).

File-as-concept is the OKF-native model and it fits a docs KB: one doc ≈ one
primary concept (its top-level `type`), with `kb.relations[]` carrying typed edges
to other concept-files over OKF's untyped links. Multi-entity docs use
`kb.relations[]`; they do not need a top-level entity array.

### 9.5 Integration levels + grounded cost

```
 L1 CONSUME  point kb at an OKF bundle            ALREADY WORKS (OKF is just markdown;
             + map top-level `type` → entity node,  existing fs/git/npm/https resolvers
               recognize index.md / log.md          + link-graph already index it)
 L2 PRODUCE  `kb annotate --okf` writes an absent  cost: frontmatter naming (§9.4)
             top-level `type` only (non-clobbering) → KB docs = a valid OKF bundle other
                                                     OKF consumers/visualizers can read
 L3 ALIGN    publish §8 ontology as the            cost: docs only
             producer content-model; typed
             relations documented as extension
```

### 9.6 Reserved-file mapping

- `log.md` (§7): date-grouped, newest-first, ISO 8601 `YYYY-MM-DD` headings, prose
  entries with a leading bold convention word. The Tier-1a `kb:changedBy` extractor
  SHOULD also read `log.md` date entries where present; emitting `log.md` from our
  `See change:` history is optional (L2 producer nicety).
- `index.md` (§6): directory listing for progressive disclosure — the direct OKF
  analog of the directory-level `AGENTS.md` chain; no new mechanism needed.

### 9.7 Caveat

OKF is **v0.1 Draft**: minor bumps add optional fields (safe); a major bump may
rename required fields or reserved filenames. Lock-in is near-zero (markdown+YAML),
but pin conformance to a stated OKF version, expose it as a lint (`kb okf lint`),
and re-verify on OKF version bumps rather than tracking `main`.

## 10. Resolved design decisions (re-check 2026-12-05, revised after doubt review)

A re-check against the `unify-context-manager` family found four open
questions (D1–D4). A doubt review then found approval bypassable, promotion
unsafe and ownership incomplete; D5–D7 and the D1–D4 revisions resolve it. The
delta specs, tasks and `test-plan.md` carry the behaviour.

### D1 — `kb:` block parsing is a separate pure, total sub-parser

**Decision.** A new module `packages/kb/src/kb-block.ts` exports

```ts
parseKbBlock(input: {
  rhs: string;        // raw text after `kb:` on the key line (comment-stripped)
  lines: string[];    // the indented subtree lines, raw, LF-normalized
  firstLine: number;  // 1-based FILE line of the `kb:` key line
  oversize: boolean;  // true when the collector stopped at the byte cap
}): { ok: true; block: KbAnnotationBlock }
  | { ok: false; code: KbBlockErrorCode; reason: string; line: number }
```

`line` is always a 1-based **file** line (`firstLine` + offset), so the
diagnostic points into the real file. It is pure (no I/O, no globals) and
total (never throws, for any input).

Handoff from `frontmatter.ts` (outer grammar unchanged). Today the `kb` branch
(`frontmatter.ts:94`) skips the indented subtree and discards both the key-line
RHS and the lines. It now collects, without changing any other key's parse:
the RHS; the subtree lines up to the cap; and the key's file line. Input is
already BOM-stripped and CRLF/CR→LF normalized for the whole text
(`frontmatter.ts:64`), so the parser sees LF only. The collector measures the
**UTF-8 byte length** of the joined subtree (lines joined with `\n`) as it goes
and stops at 65,536 bytes with `oversize: true` — no unbounded string is ever
built. `parseFrontmatter` returns the result as `kbBlock` beside `fm`;
`"kb" in fm` stays `false`.

Grammar: block maps, block lists (`- `) and scalars only. Scalars: plain;
`"…"` with escapes `\"` and `\\` only; `'…'` with `''` for a quote. Bounds:
depth ≤ 4, ≤ 500 items per list, subtree ≤ 65,536 UTF-8 bytes.

Whole-block rejection (`ok: false`, no row from the block). Error codes:

| code | cause |
|---|---|
| `inline-value` | non-empty RHS (`kb: {…}`, `kb: x`) |
| `duplicate-kb-key` | a second top-level `kb:` key (both blocks ignored) |
| `flow-collection` | a value starting with `{` or `[` |
| `tab-indentation` | a tab in indentation |
| `depth` / `list-size` / `byte-size` | a bound exceeded |
| `duplicate-key` | a key repeated within one map |
| `syntax` | any other unparsable line (unbalanced quote, bad indent) |
| `schema` | typed shape fails: unknown field, wrong scalar type, missing `predicate`/`object`/`id`/`type`, `status` ∉ {proposed, approved, rejected}, `source` ∉ {llm, human, deterministic}, `confidence` ∉ [0,1] |

`kb index` prints one line per rejected block:
`kb index: ignored kb: block in <path>:<line>: <code>`; the rest of the file's
frontmatter (`tags`, `type`, facets) indexes as before. Per-item *semantic*
failures (tier, range, reserved predicate, authorization, entity-id grammar)
are not parse errors: they drop only that item (D5).

`kb-block.ts` is imported by the indexer closure, so it joins
`ROW_PRODUCING_FILES` (`packages/kb/bin/lib/engine-fingerprint.mjs`) in the same
commit as the `frontmatter.ts`/`indexer.ts` edits — `rowsHash` bumps once and
`engine-row-closure.test.ts` stays green without a non-row exception.

**Rationale.** The general parser is a deliberately small YAML subset shared by
every indexed file; growing it puts every file at risk for a block only
annotated files carry. Forwarding RHS + subtree + offset loses nothing the
decision needs (inline forms, duplicate keys, file line). Bounds are applied
before the join, so a hostile bundle cannot make the indexer allocate an
unbounded string (OKF consumer path, §9.5 L1).

**Rejected.** (a) Extend `frontmatter.ts` to nested maps — widens every file's
failure surface. (b) A full YAML dependency — anchors/aliases/flow forms are the
unbounded surface the bounds refuse. (c) Throw — one malformed file would abort
`kb index`. (d) Salvage partial blocks — a half-parsed list could emit an edge
nobody approved. (e) Join only the skipped lines (previous text) — loses
`kb: {…}`, duplicate `kb:` keys and the file offset.

### D2 — `kb ontology promote` runs a targeted, checkpointed reindex

**Decision — citations are source-qualified.** For every `kb:` item of any
status the indexer writes one inert `kb:cites` edge from the file node to a
path-less entity node per vocabulary CURIE the item uses: the predicate, the
entity `type`, and the type of every entity-id endpoint. Because file nodes are
named source-relatively and `nodes` is `UNIQUE(type,name)` without a root
(`sqlite-store.ts:33–36`), an edge cannot say which source declared it. The
ownership record `graph_decls` (D3, endpoints stored as typed `(type, name)`
keys, never rowids) therefore also holds a row for every `kb:cites` edge, and
promotion selects targets from it with no join on `nodes`:

```sql
SELECT DISTINCT root, path FROM graph_decls
WHERE rel = 'kb:cites' AND dst_type = 'entity' AND dst_name = ?
```

`kb:cites` is reserved: a `kb:` item may not use it (D5), and traversal filters
it in the recursive step and in backlinks unless `--rel kb:cites` (D6).

**Decision — one replace routine.** The per-file loop body of `indexSource`
(function at `indexer.ts:164`; loop body ≈ `:237–322`: stat, read, hash,
`deleteByPath`, chunk, emit, `setFileState`; line numbers drift, re-check at
implementation) is extracted as `indexOneFile(store, src, rel, ctx)`. The walk
calls it unchanged (mtime/hash skip on). A new
`reindexSelected(store, src, rels, opts)` calls the same routine with the skip
**bypassed for the targets only**, and keeps everything else of a pass: the
source is resolved through the same config + trust path (`sources.ts`); the
same gitignore matcher and the same include/exclude/extension/agents filter
decide each target (a target that is now ignored, filtered or missing is
removed exactly as the walk's deletion sweep would: `deleteByPath` +
`demoteNode`); `reconcileChunkMap` runs first; writes go in `BEGIN IMMEDIATE`
batches; `sweepPlaceholders` runs at the end. It takes the same
`IndexOptions.signal` and `onProgress` as `indexSource`: the signal is checked
before each target, an abort throws `KbIndexAborted` after the current batch
commits (every committed batch is a whole file, so no target is left
half-replaced and a promote checkpoint stays resumable), and `onProgress({root,
done, total})` fires at each commit with `total` = the target count. It never enumerates the source
and never prunes a non-target path. Bystanders (non-targets, same or other
root, same relative path in another root) keep their chunks, properties, file
state and kb-plane rows byte-identical.

**Decision — frozen ontology snapshot per writer.** `loadConfig` (`config.ts:410`) loads the
effective ontology once — project `ontology.json` merged with the vendored
imports — into `cfg.ontology = { terms, hash }`, where `hash` = sha256 of the
canonical JSON of the merged terms (so a vendored-vocab update changes it).
`indexOptionsFromConfig` (the ONE derivation every docs writer uses: `kb
index`, CLI auto-index, kb-extension background reindex, dashboard job, seed)
forwards it, and every emission in the pass uses that snapshot. The snapshot
hash joins `indexOptionsHash` (`config.ts:252`), so the per-source gate
`gate:<root>` (`index-gate.ts:41`) is stale whenever the ontology changed
**out of band** (hand edit, vendored update, branch switch): the next pass of
any writer forces that source once, and `sourceIsSeedable` refuses a seed
whose gate recorded a different ontology. Normal promotion never relies on
that path.

**Decision — durable, idempotent promotion checkpoint.** `kb ontology promote
<curie>`:

1. Opens the existing store only: an existence check, then a writable open
   with no first-index and no auto-reindex (never `openStoreForQuery`,
   `cli.ts:99`, which builds a missing index; `SqliteFtsStore.openExisting`,
   `sqlite-store.ts:139`, is read-only).
   No db ⇒ write `ontology.json` (temp + rename, compare-and-swap on the hash
   read at start), dequeue, print `promoted <curie>: no index; re-indexed 0
   file(s)`, exit 0.
2. Store behind the running engine (`SCHEMA_VERSION` or engine record stale for
   every source) ⇒ ontology write + dequeue only, print `promoted <curie>:
   index rebuild pending; re-indexed 0 file(s)`; the forced rebuild applies
   the new ontology.
3. Otherwise, inside one `BEGIN IMMEDIATE`: finish any pending checkpoint
   first (below); compute targets (SQL above); insert
   `kb_meta['ontology:promote'] = {curie, prev, next, targets:[{root,path}]}`;
   write `ontology.json` (CAS on `prev`, version bump); COMMIT. A crash before
   COMMIT leaves the file at `next` with no checkpoint — the gate's ontology
   hash then forces a full heal (correct, slower).
4. Runs `reindexSelected` per target root with the `next` snapshot. A target
   whose root is no longer resolved or trusted is not read: its `gate:<root>`
   is deleted so that root's next pass is forced.
5. In one final transaction: restamp `gate:<root>` from the `prev` options
   hash to the `next` one for every root whose gate was current (only targets
   could differ), delete the checkpoint, then dequeue the curie from
   `review-queue.jsonl` and print `promoted <curie>: re-indexed <N> file(s)`.
   Success is reported and the queue entry removed only here.

Every docs writer checks `ontology:promote` at pass start and inside each
batch transaction: snapshot = `next` ⇒ complete steps 4–5 first (resume;
idempotent because `indexOneFile` is a pure function of file + snapshot);
snapshot = `prev` ⇒ abort the pass with `kb index: ontology promotion in
progress; retry` before any further write; any other hash ⇒ out-of-band
during promotion ⇒ delete the checkpoint and proceed (the gate forces the
source). Two concurrent promotes serialize on `BEGIN IMMEDIATE`; the second
finishes the first's checkpoint before writing its own. The kb-extension
background reindex treats the abort as a failed pass (its pull-tool answer
carries the existing staleness report) and retries on its next trigger with a
freshly loaded snapshot.

`reject` changes no emitted row (review status is not affected), so it writes
the stop-list and bumps the version without a checkpoint; its gate restamp is
done in the same transaction for every current gate.

**Rationale.** Promotion changes no markdown, so the incremental walk would
never flip unchanged files; `graph_decls` bounds the work to the files whose
rows can change and names them by `(root, path)`. Sharing `indexOneFile`
instead of narrowing the walk keeps trust, gitignore, filters, row-map
reconciliation and batching identical (a subset handed to `indexSource` would
prune every omitted path). The checkpoint makes ontology state and graph state
move together or recover; the snapshot hash in the gate catches every change
that bypasses `promote`.

**Rejected.** (a) Full reindex on promote — re-chunks the tree for a vocabulary
edit. (b) Lazy flip on the next `kb index` — never happens for unchanged
files. (c) Ontology hash in every **file**'s state hash — any promote re-chunks
every annotated file; in the per-source gate it costs a full pass only on
out-of-band edits. (d) Scan frontmatter on disk at promote time — O(repo)
reads, a second parser path. (e) Citations in `properties` — they would
surface as facets. (f) `SELECT DISTINCT f.name` over `edges` (previous text)
— not source-qualified. (g) Dequeue before reindexing (previous text) — a
crash leaves the term promoted and the graph stale with no record.

### D3 — Typed endpoints, path-less entities, declaration ownership

**Decision.**

- **Typed endpoints.** Every edge write resolves both endpoints by
  `(type, name)`. `GraphEdge` gains `srcType`/`dstType`; the indexer and
  `replaceItem` pass them for built-in edges too (`file`, `heading`, `tag`).
  `addEdge`'s `WHERE name=? LIMIT 1` (`sqlite-store.ts:464`) goes, so a file
  named `kb:Component/a.md` and the entity `kb:Component/a.md` are distinct and
  edges cannot depend on insertion order.
- **Entities.** Every entity node (Tier-1a, top-level `type`, `kb:` items,
  lesson endpoints, `kb:cites` vocabulary targets) is path-less, keyed by
  `(entity, <id>)`, carries no per-file attribute (label, confidence stay in
  frontmatter).
- **Ownership of every kb-plane edge.** `graph_decls(root, path, src_type, src_name,
  dst_type, dst_name, rel, PRIMARY KEY(root, path, src_type, src_name,
  dst_type, dst_name, rel))`, indexes on `(src_type, src_name, dst_type,
  dst_name, rel)` and on `(rel, dst_type, dst_name)`, holds one row per (declaring file, kb-plane edge) for **every**
  edge the kb plane produces (endpoints are typed `(type, name)` keys, never
  node rowids, so a swept-then-recreated node keeps matching its decl rows; no
  invariant about node lifetime is needed), whatever its source endpoint: file→entity,
  entity→entity, entity→file, file→file typed relations, `kb:cites`,
  `kb:mentions`, `kb:type`, `kb:identifiedAs`, Tier-1a and lesson edges.
  `deleteByPath(root, path)` deletes that file's decl rows and then every
  kb-plane edge with no remaining decl row. Its existing name-keyed outbound
  delete is restricted to the built-in rels (`child_of`, `links_to`,
  `references`, `has_tag`), so a kb-plane edge is removed only through its
  decls. Edit (re-chunk), deletion (walk sweep), promotion targets and
  `dropRoot` all go through `deleteByPath`, so all four prune.
- **Standalone entities.** An emitted `kb.entities[]` item writes a file-owned
  `kb:mentions` edge file → entity. An approved entity cited by no relation
  therefore keeps a reference and is not swept.
- **GC.** After each pass (and after `reindexSelected`) `sweepPlaceholders`
  deletes path-less nodes no edge references.

The node/edge set is a pure function of the set of indexed files'
declarations, so it is independent of processing order.

**Rationale.** The KG invariant compares nodes by `(type, name, path)`; a node
carrying its first writer's path or label differs by order. Owning only
file-sourced and entity→entity edges (previous text) left entity→file edges
outliving their declarer and swept standalone entities at once.

**Rejected.** (a) First-writer-wins attributes — order-dependent. (b) Entity
owned by its first citer's path — deleting it drops a node others cite. (c)
Edge `weight` as a reference count — a decrement needs the old declarations,
gone after an edit. (d) Never collect entities — dead nodes accumulate. (e)
Ownership only for entity→entity edges (previous text) — incomplete.

**Known limit (unchanged).** Built-in rows of two sources holding the same
relative path still share one file node (`nodes` has no root). kb-plane rows
are decl-owned per `(root, path)` and survive the other root's re-chunk; the
graph-equality invariant keeps its existing duplicate-path caveat.

### D4 — `kb:about` is the LLM concept edge; lessons use authorized deterministic edges

**Decision.** `kb:about` keeps its §8.3 meaning: LLM tier, range
`skos:Concept`, through annotation + human review. The `unify-context-manager`
D4 lesson anchor is `kb:anchoredTo`. The seeded ontology declares the lesson
set with tier `deterministic:lesson` (`kb:anchoredTo`, `kb:fixes`,
`kb:decidedIn`, `kb:replacedBy`; `kb:supersedes` lists `llm` and
`deterministic:lesson`) and the type `kb:Lesson`.

**Authorized lesson provenance.** A `source: deterministic` item is honoured
only when its file is an *authorized lesson*: the file's realpath lies under
`<project root>/.pi/lessons/` (project scope) or `~/.pi/agent/lessons/`
(global scope), it was read from a **filesystem** source (never git/npm/https),
and its top-level `type` is `kb:Lesson`. Authorization uses the absolute path,
so it holds whether the source dir is the repo root, `.pi/`, or the lesson dir
itself (nested roots). Any other file's deterministic item emits nothing (only
its `kb:cites` rows) and prints
`kb index: rejected kb: item in <path>:<line>: deterministic item outside a lesson root`.
Lesson files are never annotated (D7), carry no `annotator` map, and their
items' `status` is consulted only for `rejected`.

**Tier-1a provenance scope.** The indexer-tier extractors (`kb:changedBy`,
`kb:partOf`, `kb:realizes`; §8.1) have no per-item authorization, but they write
edges onto *shared, project-global* entity nodes (`kb:Package/<pkg>`,
`change:<id>`, `kb:Capability/<cap>`), so they hold the same
provenance bar: a file yields Tier-1a edges only if it was read from a
**filesystem** source (never git/npm/https, including an OKF bundle consumed
per §9.5) and its realpath lies inside the project working tree. Any other
file — e.g. a remote repo that happens to contain `packages/kb/x.md`,
`openspec/changes/…` or `See change: …` text — indexes its chunks and built-in
edges and emits no Tier-1a edge, and prints no diagnostic (it is not an
error). Open-world merging of remote structure into project entity ids is
refused rather than accepted.

**Entity-id grammar (shared with the umbrella).** The endpoint type is a pure
function of the id string, so domain/range checks are file-local:

| id form | type | notes |
|---|---|---|
| `<self>` | `file` | the declaring file node (default subject) |
| `[[target]]` | `file` | normalized as wikilinks are today |
| `change:<id>` | `kb:Change` | `<id>` = change directory name; archive `YYYY-MM-DD-<id>` strips the date |
| `kb:Package/<pkg>` | `kb:Package` | workspace package (Tier-1a `kb:partOf`) |
| `kb:Capability/<cap>` | `kb:Capability` | |
| `path:<p>` | `kb:Path` | `<p>` repo-relative POSIX, normalized, no `..`/leading `/`/`./` |
| `symbol:<p>#<name>` | `kb:Symbol` | qualified by its file |
| `cmd:`, `err:`, `pkg:`, `env:`, `session:` | `kb:Command`, `kb:Error`, `kb:NpmPackage`, `kb:EnvVar`, `kb:Session` | `pkg:` = npm package |
| `lesson:<id>` | `kb:Lesson` | lesson frontmatter `id` |
| `<Type>/<local>` where `<Type>` is a CURIE | `<Type>` | e.g. `skos:Concept/transport`; `kb:Change/…` and `kb:Lesson/…` are invalid (use `change:`/`lesson:`) |

Anything else is an invalid id (item dropped with a diagnostic). `path:` and
`symbol:` ids are repo-relative and are entity nodes, never file nodes: file
nodes are named source-relatively and are not root-qualified, so a
repo-relative anchor cannot name one unambiguously. Global-scope lessons carry
no `path:`/`symbol:` objects (they would be ambiguous across projects); such an
item is dropped with a diagnostic.

**Closed lesson rules** (deterministic tier only):

| predicate | subject | object |
|---|---|---|
| `kb:anchoredTo` | `<self>` | `path:` or `symbol:` |
| `kb:fixes` | `err:` | `cmd:` |
| `kb:supersedes` | `<self>` | `lesson:` |
| `kb:decidedIn` | `<self>` | `change:` |
| `kb:replacedBy` | `cmd:` or `pkg:` | same prefix as the subject |

Each authorized lesson with an `id` also emits `<self> kb:identifiedAs
lesson:<id>`, so `kb:supersedes` joins lesson files in one hop. Tier-1a
`kb:changedBy`/`kb:realizes` and lesson `kb:decidedIn` all target the same
`change:<id>` node.

**Rationale.** One predicate with two producers would mix reviewed concept
edges with staleness anchors, and an anchor's range is not `skos:Concept`.
Authorization by location, not self-label, keeps an ordinary or external doc
from minting unreviewed graph truth.

**Rejected.** (a) Share `kb:about` — mixed provenance, range violation. (b)
Separate lesson graph — loses `--rel` traversal across docs and lessons. (c)
Route lesson edges through review — the umbrella makes them deterministic by
construction. (d) Trust any item self-labelled `source: deterministic`
(previous text) — forgeable by any doc. (e) `path:` anchors as file nodes
(previous text) — source-relative names make them ambiguous.

### D5 — Review status, vocabulary eligibility and the effective-state truth table

**Decision.** `status` is review status, written by a human. The indexer
derives each item's **effective state** per pass from the frozen snapshot:

| # | source | status | checks (reserved, id grammar, tier, domain/range, lesson auth) | vocab (every CURIE in ontology) | effective | rows |
|---|---|---|---|---|---|---|
| 1 | any | `rejected` | — | — | rejected | `kb:cites` only |
| 2 | llm / human | `proposed` | — | — | staged | `kb:cites` only |
| 3 | llm / human | `approved` | fail | — | invalid (diagnostic) | `kb:cites` only |
| 4 | llm / human | `approved` | pass | unknown | vocabulary-blocked | `kb:cites` only |
| 5 | llm / human | `approved` | pass | known | emitted | edge / `kb:mentions` + `kb:cites` |
| 6 | deterministic | `proposed`/`approved` | fail (incl. not an authorized lesson) | — | invalid (diagnostic) | `kb:cites` only |
| 7 | deterministic | `proposed`/`approved` | pass | known | emitted | edge + `kb:cites` |
| 8 | deterministic | `proposed`/`approved` | pass | unknown | vocabulary-blocked | `kb:cites` only |

Tier rule inside "checks": `llm` and `human` items need a predicate whose tier
includes `llm` (so a hand-authored `source: human` item cannot use a
deterministic-tier predicate such as `kb:anchoredTo`: `tier human not allowed
for <predicate>`; lesson anchors are authored as `source: deterministic` in an
authorized lesson file, D4); `deterministic` items need `deterministic:lesson`; no item may
use a `regex:`/`structure:` (indexer-only) or reserved predicate. Unknown vocab
is not a diagnostic (it is the review queue's job); invalid items print
`kb index: rejected kb: item in <path>:<line>: <reason>`.

- The annotator writes every new llm item `proposed` (row 2). Known vocabulary
  never approves.
- `kb annotate approve <path…>` flips every `proposed` llm item in those files;
  `kb annotate approve --term <curie> [path…]` flips every `proposed` item
  using that CURIE (default: all authorized annotation paths). `kb annotate
  reject` is symmetric. Neither touches `rejected` or non-llm items. Both are
  deterministic frontmatter edits (a git diff). The annotator and the
  `kb-annotate` SKILL never call them; the SKILL hands review to the user.
- `kb ontology promote` moves row 4 → row 5 (and 8 → 7) only. Rows 1, 2, 3
  are unchanged by any promotion.

**The no-op promise, scoped.** With `annotation.enabled` unset, `kb annotate`
makes no model call and writes nothing. For a file with no `kb:` key, the
built-in rows — parsed `fm`, chunks, meta chunk, properties, `child_of`,
`links_to`, `references`, `has_tag` — are identical to today. The new
deterministic rows (Tier-1a, `kb:type`) are additive and are not covered by
that promise.

**Rejected.** (a) Known vocabulary ⇒ approved (previous text) — a reviewable
diff is not a review. (b) Promotion flips `proposed` ⇒ `approved` (previous
text) — approves assertions nobody read and could resurrect rejected ones.
(c) Store vocabulary eligibility in the file — it changes with the ontology,
not with the file.

### D6 — Traversal changes are CLI/store-only

**Decision.** `store.neighbors(node, depth, rel?)` and `store.backlinks(node,
rel?)` accept a built-in rel or a CURIE; the CLI validates `--rel` against
that grammar (else exit 2). Without a filter, `kb:cites` is excluded inside the
recursive step (so traversal never passes through a vocabulary node) and in
backlinks; with `--rel kb:cites` only those rows are followed. Origin nodes
stay excluded from results, including via self-edges (`x skos:related x`).

Out of scope, unchanged: `kb_search` (posts cloneable `SearchOpts` to the
query worker and pins `expandGraph: false`, `kb-extension/src/extension.ts:
328–342`), `kb_get` and its shared `fetch-resolve.ts` markers (`section-missing`
etc.), proximity budgeting (`sqlite-store.ts:653`), and graph expansion — the
store has no `expandGraph` consumer today, so this change specifies none. No
`SearchOpts` key is added. `kb_neighbors` (extension) calls `store.neighbors`
without a rel, so it inherits the `kb:cites` exclusion with no API change.

### D7 — Config layering, authorization, migration

**Config.** `annotation { enabled, model, paths, minConfidence, batchSize }`
and `ontology { path, imports }` join `NESTED_KEYS` (`config.ts:228`) so a
partial project layer (`{annotation:{batchSize:4}}`) keeps inherited fields,
and are checked by `validateConfig`. Defaults: `enabled: false`, `paths: []`.

**Authorization.** Opt-in (`annotation.enabled === true` after layering) is
necessary, not sufficient. `kb annotate` sends a file's body to a model and
writes its frontmatter only if the file: was read from a filesystem source
(TOFU trust for a git/npm/https source grants indexing, never egress or
edits); lies inside the project working tree; matches `annotation.paths`; and
is not under a lesson root. Other files are skipped and counted
(`skipped <n> unauthorized file(s)`). `kb annotate approve|reject` edit only
the same set. `kb ontology promote|reject` write only under
`.pi/dashboard/kb-ontology/`. Neither indexing nor any background job ever
runs the annotator.

**Model.** kb has no model client. As in `migrate-runner.ts`, `kb annotate`
takes candidates through an injected port; the `kb-annotate` SKILL supplies it
by spawning `@fast` subagents. kb imports neither Roles nor Subagents; with no
port or an unresolvable `annotation.model`, `kb annotate` exits 2 with
`kb annotate: no model configured` and writes nothing.

**Migration (upgrade).** `graph_decls` is DDL ⇒ `SCHEMA_VERSION` 4 → 5 (DDL
golden test). `init()` creates the table in place (`IF NOT EXISTS`); nothing
rebuilds on open. The first gated pass of any writer sees `gate:<root>` stale
(schema + `rowsHash` + ontology hash) and forces each source once, re-chunking
in place through `deleteByPath`; it stamps each source only after its walk
completes. An interrupted first pass leaves the gate unstamped, so the next
pass forces again. The second pass changes nothing. Stop background writers
(`pi-dashboard` restart / `npm run reload`) before upgrading so an old-engine
writer does not interleave; old-engine readers on the new db are harmless (one
extra table).

**Downgrade (rollback).** An old engine would leave kb-plane edges it cannot
delete. Procedure: stop the dashboard and every pi session (drain readers and
writers — Windows refuses to unlink an open db), delete `index.db` and its
`-wal`, `-shm` and `.tmp-*` sidecars, then index with the old engine.
`ontology.json`, `review-queue.jsonl` and all frontmatter are repo files and
are untouched.
