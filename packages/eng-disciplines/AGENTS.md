# DOX — packages/eng-disciplines

Cross-cutting engineering-discipline skills for pi sessions. NL-triggered, orthogonal to the openspec pipeline. One row per source file.

| File | Purpose |
|------|---------|
| `.pi/skills/code-simplification/SKILL.md` | Active simplify pass. Triggers "simplify this", "reduce complexity". Adapted from Addy-Osmani agent-skills (MIT). |
| `.pi/skills/deepen-modules/REFERENCE.md` | Architecture vocabulary (module, interface, depth, seam, adapter, leverage, locality), deletion test,… → see `.pi/skills/deepen-modules/REFERENCE.md.AGENTS.md` |
| `.pi/skills/deepen-modules/REPORT.md` | Single-file HTML report contract: mkdtemp dir under `$TMPDIR`/`/tmp`/`%TEMP%`, OS opener table… → see `.pi/skills/deepen-modules/REPORT.md.AGENTS.md` |
| `.pi/skills/deepen-modules/SKILL.md` | Shallow-module survey: read glossary/ADR/`(durable)` first, hot-spot scope, deletion test, report, hand off… → see `.pi/skills/deepen-modules/SKILL.md.AGENTS.md` |
| `.pi/skills/domain-glossary/DECISION-FORMAT.md` | Decision gate, record location, `NNNN` 4-digit zero-padded highest-existing+1 numbering, title/status/context/decision/consequences skeleton. See change: add-deepen-modules-and-domain-glossary-skills. |
| `.pi/skills/domain-glossary/GLOSSARY-FORMAT.md` | Glossary entry rules: bold term, 1-2 sentence definition, `_Avoid_:`, project-specific only, no implementation detail. See change: add-deepen-modules-and-domain-glossary-skills. |
| `.pi/skills/domain-glossary/SKILL.md` | One glossary per repo (lookup order, lazy create), term-drift challenge, docs-convention-aware writes,… → see `.pi/skills/domain-glossary/SKILL.md.AGENTS.md` |
| `.pi/skills/doubt-driven-review/SKILL.md` | In-flight adversarial check before a decision stands. Triggers "stress-test this", "are we sure". → see `.pi/skills/doubt-driven-review/SKILL.md.AGENTS.md` |
| `.pi/skills/interview-me/SKILL.md` | Pre-spec intent extraction, one question at a time. Triggers "interview me", "grill me". Adapted from Addy-Osmani (MIT). |
| `.pi/skills/node-inspect-debugger/SKILL.md` | Runtime state a console.log can't reach: real breakpoints + scope-chain dump. → see `.pi/skills/node-inspect-debugger/SKILL.md.AGENTS.md` |
| `.pi/skills/node-inspect-debugger/scripts/cdp-inspect.ts` | Dependency-free CDP scope dumper (Node 24 global WebSocket, no chrome-remote-interface). → see `.pi/skills/node-inspect-debugger/scripts/cdp-inspect.ts.AGENTS.md` |
| `.pi/skills/observability-instrumentation/SKILL.md` | Runtime visibility: logging/metrics/tracing. Triggers "instrument this", "add metrics". Adapted from Addy-Osmani (MIT). |
| `.pi/skills/performance-optimization/SKILL.md` | Measure-first perf. Triggers "it's slow", "profile this". Adapted from Addy-Osmani (MIT). |
| `.pi/skills/reverse-spec-for-rebuild/SKILL.md` | Rebuild-package extractor. 14-step procedure: scratch-ignore check (ask → `.git/info/exclude`) →… → see `.pi/skills/reverse-spec-for-rebuild/SKILL.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/eval/answer-key.json` | Fixture ground truth (generated, 45 items): rules R1-R11 explicit + I1-I6 implicit, S1 sta… → see `.pi/skills/reverse-spec-for-rebuild/eval/answer-key.json.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/package.json` | Fixture manifest (`rsfr-fixture-orders`, `bin.orders`) — exercises kb-less manifest discovery. Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/cli.ts` | Fixture CLI: `quote`/`submit` commands, `--dry-run` flag, exit 0/1/2. Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/config.ts` | Fixture config loader: `ORDERS_CONFIG_PATH`, `ORDERS_LOG_LEVEL`, key `approval.autoApproveLimit` (value… → see `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/config.ts.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/errors.ts` | Fixture error codes + `OrderError` + `HTTP_STATUS` map. Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/events.ts` | Fixture WS events `order.submitted|approved|cancelled`, `subscribe`/`publish`. Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/http.ts` | Fixture framework-free route table (6 routes) + `handle` (OrderError → mapped status, else 500 INTERNAL). Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/index.ts` | Fixture barrel export. Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/model.ts` | Fixture entities `Order`/`OrderLine`; `parseOrder` defaults `priority` → `normal`, non-`gold` tier → `standard` (planted implicit rules). Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/orders.ts` | Fixture lifecycle: validation, `TRANSITIONS` state machine, auto-approve on submit, planted inclusive-limit… → see `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/orders.ts.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/pricing.ts` | Fixture pricing: volume tiers, coupon max (unknown coupon swallowed), gold +2pt, express fee, 27% VAT, `round2`. Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/fixture/src/tools.ts` | Fixture agent tool `orders_quote` (prices without storing). Unpublished. See change: add-reverse-spec-for-rebuild. |
| `.pi/skills/reverse-spec-for-rebuild/eval/score.md` | Judge procedure: isolated temp-repo run (plain-repo variant A), metrics + targets (rule recall/precision… → see `.pi/skills/reverse-spec-for-rebuild/eval/score.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/prompts/auditor-rebuild.md` | Auditor prompt (`@research`), modes `capability` / `cross-cutting`. → see `.pi/skills/reverse-spec-for-rebuild/prompts/auditor-rebuild.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/prompts/completeness.md` | Completeness prompt (`@fast`): grep inventory (TS-first) of tool-command, env-var, cli-flag, http-route,… → see `.pi/skills/reverse-spec-for-rebuild/prompts/completeness.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/prompts/discovery.md` | Discovery prompt (`@compact`): kb tree when present else manifests/entry points/dirs → strict JSON capability… → see `.pi/skills/reverse-spec-for-rebuild/prompts/discovery.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/prompts/generator-rebuild.md` | Generator prompt (`@fast`): code-is-data rule, cross-boundary STEP 1, state/edge/error checklists, rule… → see `.pi/skills/reverse-spec-for-rebuild/prompts/generator-rebuild.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/prompts/crud-classifier.md` | CRUD classifier (`@fast`, per screen batch): `crud-draft`, follows effects/calls to entity + C/R/U/D or unmapped; writes `diagrams/crud/<SCR>.json`; loops on `check-crud`. See change: add-crud-matrix. |
| `.pi/skills/reverse-spec-for-rebuild/prompts/sequence-generator.md` | Sequence generator (`@fast`, per user action): deepens a `sequence-from-ui` draft to the process boundary; one cite per message; loops on `check-sequences --app`. See change: add-behaviour-diagrams. |
| `.pi/skills/reverse-spec-for-rebuild/prompts/state-machine-generator.md` | State-machine generator (`@fast`, per entity field): states = `allowed:` values, one transition per write… → see `.pi/skills/reverse-spec-for-rebuild/prompts/state-machine-generator.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/prompts/uc-linker.md` | Use-case linker (`@fast`, per use-case batch): `uc-link-draft`, links BPMN steps to UI actions with evidence… → see `.pi/skills/reverse-spec-for-rebuild/prompts/uc-linker.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/prompts/ui-screen-generator.md` | UI screen generator prompt (`@fast`, one per screen/dialog): writes only `PKG/ui/screens/<ID>.json` per… → see `.pi/skills/reverse-spec-for-rebuild/prompts/ui-screen-generator.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/prompts/usage-mapper.md` | Usage mapper (`@fast`, 1): `usage-draft`, log types → writing code line, kind, actions, use cases or unmapped; no customer data; loops on `check-usage --complete`. See change: add-usage-evidence. |
| `.pi/skills/reverse-spec-for-rebuild/prompts/variability-classifier.md` | Variability classifier (`@fast`, 1): `variability-draft`, config paths → features (condition, cites, affects,… → see `.pi/skills/reverse-spec-for-rebuild/prompts/variability-classifier.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/references/behavior-checklists.md` | State-machine / edge-case / error checklists as Requirement/… → see `.pi/skills/reverse-spec-for-rebuild/references/behavior-checklists.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/references/package-templates.md` | Templates: README (commit SHA), `model.md`, `rules.md` (BR-N… → see `.pi/skills/reverse-spec-for-rebuild/references/package-templates.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/references/provenance.md` | Cite format `<!-- cite: ref=path:L-L, confidence=..… → see `.pi/skills/reverse-spec-for-rebuild/references/provenance.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/references/ui-extraction.md` | Frontend UI phase: steps table (inventory → effective config… → see `.pi/skills/reverse-spec-for-rebuild/references/ui-extraction.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/references/ui-model.md` | Screen/dialog record format (`ui/screens/<ID>.json`): id, ki… → see `.pi/skills/reverse-spec-for-rebuild/references/ui-model.md.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/guard.mjs` | Deterministic guards (Node ≥20, no deps). `check-dest <path>… → see `.pi/skills/reverse-spec-for-rebuild/scripts/guard.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/adapters/angularjs.mjs` | Built-in stack adapter, AngularJS 1.x, no app knowledge: ng-… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/adapters/angularjs.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/compare.mjs` | `compare.mjs <prose.bpmn> <from-code.bpmn>`: refs in both /… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/compare.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/config-reads.mjs` | `config-reads.mjs <app> <adapter> <pkg>` → `ui/_config-reads… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/config-reads.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/config.mjs` | `config.mjs <app> <adapter> <variant> <out>`: effective per-… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/config.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/fill.mjs` | `fill.mjs <prompt.md> <job.json> <ID>`: fills `{KEY}` placeh… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/fill.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/flow.mjs` | `flow.mjs <pkg> <flows-job.json> <UC> <outDir>`: UI actions… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/flow.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/forms.mjs` | `forms.mjs <effective.json> <adapter> <formKey> <FRM-id> <ou… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/forms.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/gate.mjs` | `gate.mjs <app> <pkg>`: screen-record gate (cites resolve, t… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/gate.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/inventory.mjs` | `inventory.mjs <app> <adapter> <out>`: behavioural inventory… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/inventory.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/js-literal.mjs` | `parseLiteralAt(src, pos)` → `{ value, end }`: static JS lit… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/js-literal.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/lib-html.mjs` | Dependency-free HTML template parser: `parseHtml` (tree with… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/lib-html.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/lib.mjs` | Shared helpers: `loadAdapter(nameOrPath)` (built-in `adapter… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/lib.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/refs-for.mjs` | `refs-for.mjs <pkg> <file> [from] [to]`: BR/QUIRK/GAP ids ci… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/refs-for.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/screen-form.mjs` | `screen-form.mjs <pkg> <DLG-id>`: template-defined dialog fi… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/screen-form.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/screen-plan.mjs` | `screen-plan.mjs <app> <adapter> <pkg> <ID> [effective.json]… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/screen-plan.mjs.AGENTS.md` |
| `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/style-kit.mjs` | `style-kit.mjs <app> <adapter> <kit-job.json> <outDir>` → `s… → see `.pi/skills/reverse-spec-for-rebuild/scripts/ui-extract/style-kit.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/assets/ifml-js/` | Vendored, unmodified ifml-js 0.3.0 (`ifml-navigated-viewer.production.min.js`, `diagram-js.css`,… → see `.pi/skills/rebuild-package-diagrams/assets/ifml-js/.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/assets/ifml-js/README.md` | Vendor note: ifml-js 0.3.0 unmodified, files list, bpmn.io license (watermark stays visible); used only by `run-pilot.sh` → `build-site --ifml-js/--ifml-css`. |
| `.pi/skills/rebuild-package-diagrams/SKILL.md` | ER + BPMN views + browsable HTML catalog over a `reverse-spec-for-rebuild` package. → see `.pi/skills/rebuild-package-diagrams/SKILL.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/architecture-mapping.md` | Architecture model kinds → C4/C5 terms, view list, lifting r… → see `.pi/skills/rebuild-package-diagrams/references/architecture-mapping.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/behaviour-mapping.md` | Sequence / collaboration / state-machine / object record for… → see `.pi/skills/rebuild-package-diagrams/references/behaviour-mapping.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/crud-matrix.md` | CRUD steps (`crud-draft` alias index, classifier record form… → see `.pi/skills/rebuild-package-diagrams/references/crud-matrix.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/splitting.md` | Size budget (`--max-nodes`/`--max-edges`, `MAX_NODES`/`MAX_E… → see `.pi/skills/rebuild-package-diagrams/references/splitting.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/bpmn-mapping.md` | Use-case test (actor + trigger + ≥2 steps + ≥1 decision/fail… → see `.pi/skills/rebuild-package-diagrams/references/bpmn-mapping.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/er-mapping.md` | Entity classes, `er.json` schema (keys, `cardinality` set, `… → see `.pi/skills/rebuild-package-diagrams/references/er-mapping.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/ifml-mapping.md` | UI model → IFML mapping table, unmapped parts, metamodel-ref… → see `.pi/skills/rebuild-package-diagrams/references/ifml-mapping.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/ifml-metamodel.json` | 77 IFML 1.0 metaclasses (`abstract`, `supers`, `features {ty… → see `.pi/skills/rebuild-package-diagrams/references/ifml-metamodel.json.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/uc-links.md` | Use-case links: draft (steps, candidates), record format, `c… → see `.pi/skills/rebuild-package-diagrams/references/uc-links.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/usage.md` | Usage job format, draft, mapping gate, local aggregation, pr… → see `.pi/skills/rebuild-package-diagrams/references/usage.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/references/variability.md` | Variability inputs, record + gate rules, evaluation (prod va… → see `.pi/skills/rebuild-package-diagrams/references/variability.md.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/arch.mjs` | `diagrams/architecture.json` → `readArch`, `checkArch(pkg, m… → see `.pi/skills/rebuild-package-diagrams/scripts/arch.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/behaviour.mjs` | Behaviour models: `readBehaviour(pkg, {local})`, `checkSeque… → see `.pi/skills/rebuild-package-diagrams/scripts/behaviour.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/crud.mjs` | CRUD matrix… → see `.pi/skills/rebuild-package-diagrams/scripts/crud.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/diagrams.mjs` | CLI only (Node ≥20, no deps): `COMMANDS` map `extract-model`… → see `.pi/skills/rebuild-package-diagrams/scripts/diagrams.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/render.sh` | `render.sh <pkg> [app]`: check-use-cases → [architecture.jso… → see `.pi/skills/rebuild-package-diagrams/scripts/render.sh.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/ifml.mjs` | UI model → IFML 1.0: `buildIfml(ui)` → `{elements, flows}`… → see `.pi/skills/rebuild-package-diagrams/scripts/ifml.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/ifml-import.mjs` | Reverse: `graphToUi` (windows→screens, childless AE-reached… → see `.pi/skills/rebuild-package-diagrams/scripts/ifml-import.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/lib.mjs` | Pure parsers + gates. `extractModel` (entities, `persistent`… → see `.pi/skills/rebuild-package-diagrams/scripts/lib.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/links.mjs` | Use-case links: `bpmnSteps`, `useCasesWithXml`, `linkDraft`,… → see `.pi/skills/rebuild-package-diagrams/scripts/links.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/site.mjs` | `buildCatalog(pkgDir)` → `{data, errors}`: capabilities, ite… → see `.pi/skills/rebuild-package-diagrams/scripts/site.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/split.mjs` | Deterministic splitting… → see `.pi/skills/rebuild-package-diagrams/scripts/split.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/usage.mjs` | `decodeSource`, `readJob`, `jobEvents` (json/csv, multi-colu… → see `.pi/skills/rebuild-package-diagrams/scripts/usage.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/scripts/variability.mjs` | `readConfigInputs`, `getPath`, `variabilityDraft`, `evaluate… → see `.pi/skills/rebuild-package-diagrams/scripts/variability.mjs.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/templates/catalog.css` | Catalog page styles: sidebar tabs/list, selection bar (`[hid… → see `.pi/skills/rebuild-package-diagrams/templates/catalog.css.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/templates/catalog.html` | Page shell; placeholders `__TITLE__`, `__DATA__` (`#catalog-… → see `.pi/skills/rebuild-package-diagrams/templates/catalog.html.AGENTS.md` |
| `.pi/skills/rebuild-package-diagrams/templates/catalog.js` | Vanilla client app. Hash state `#sel=UC-..&view=merge|uc:|item:|req:|cap:|ent:`. → see `.pi/skills/rebuild-package-diagrams/templates/catalog.js.AGENTS.md` |
| `.pi/skills/review-code/SKILL.md` | Engine-agnostic inner-loop code-review discipline. Governing principle = pass on "definitely improves health"… → see `.pi/skills/review-code/SKILL.md.AGENTS.md` |
| `.pi/skills/scenario-design/SKILL.md` | Drafts adversarial real-life test scenarios from change/feature spec (OpenSpec optional). → see `.pi/skills/scenario-design/SKILL.md.AGENTS.md` |
| `.pi/skills/scenario-design/references/technique-cheatsheet.md` | How-to per design/resilience technique: EP, BVA (six values min-1..max+1), decision table, state-transition… → see `.pi/skills/scenario-design/references/technique-cheatsheet.md.AGENTS.md` |
| `.pi/skills/scenario-design/references/test-plan-schema.md` | Exact test-plan.md layout: header, soft-gate banner, per-class scenario tables (columns… → see `.pi/skills/scenario-design/references/test-plan-schema.md.AGENTS.md` |
| `.pi/skills/security-hardening/SKILL.md` | Security discipline. Triggers "security audit", "harden this", "threat model". Adapted from Addy-Osmani (MIT). |
| `.pi/skills/systematic-debugging/SKILL.md` | Post-failure root-cause discipline: 4-phase (Root Cause→Pattern→Hypothesis→Implementation), Rule of Three… → see `.pi/skills/systematic-debugging/SKILL.md.AGENTS.md` |
| `NOTICE` | Third-party attribution. Addy-Osmani agent-skills + NousResearch hermes-agent (both MIT); greenfield… → see `NOTICE.AGENTS.md` |
| `README.md` | Package overview + skills table + loading model. Row + note for `reverse-spec-for-rebuild` vs `reverse-spec-from-code`. See change: add-reverse-spec-for-rebuild. |
| `agents/doubt-reviewer.md` | doubt-driven-review reviewer def: `inherit_context: false` (CLAIM never leaks via parent snapshot), read-only… → see `agents/doubt-reviewer.md.AGENTS.md` |
| `agents/rsfr-auditor.md` | Curated subagent def (frontmatter only): `model: "@research"`. → see `agents/rsfr-auditor.md.AGENTS.md` |
| `agents/rsfr-completeness.md` | Curated subagent def: `model: "@fast"` for reverse-spec completeness. |
| `agents/rsfr-crud-classifier.md` | Curated subagent def: `model: "@fast"` for the reverse-spec CRUD classifier. See change: add-crud-matrix. |
| `agents/rsfr-discovery.md` | Curated subagent def: `model: "@compact"` for reverse-spec discovery. |
| `agents/rsfr-generator.md` | Curated subagent def: `model: "@fast"` for reverse-spec generator. Added after an earlier pilot run inherited parent Opus when `model` omitted. |
| `agents/rsfr-sequence-generator.md` | Curated subagent def: `model: "@fast"` for reverse-spec optional sequence generator. |
| `agents/rsfr-state-machine-generator.md` | Curated subagent def: `model: "@fast"` for reverse-spec optional state-machine generator. |
| `agents/rsfr-uc-linker.md` | Curated subagent def: `model: "@fast"` for the reverse-spec use-case linker. See change: add-use-case-ui-links. |
| `agents/rsfr-ui-screen-generator.md` | Curated subagent def: `model: "@fast"` for reverse-spec optional UI screen generator. |
| `agents/rsfr-usage-mapper.md` | Curated subagent def: `model: "@fast"` for the reverse-spec usage mapper. See change: add-usage-evidence. |
| `agents/rsfr-variability-classifier.md` | Curated subagent def: `model: "@fast"` for the reverse-spec variability classifier. See change: add-customer-variability. |
| `package.json` | Manifest. `pi.skills[]` registers all 12 skills; `files[]` ships `.pi/skills/` (minus… → see `package.json.AGENTS.md` |
| `src/__tests__/diagrams.test.ts` | `diagrams.mjs` extract-model (fields, persistence flag, >64… → see `src/__tests__/diagrams.test.ts.AGENTS.md` |
| `src/__tests__/split.test.ts` | split.mjs units (budget flags, areas, parts within budget +… → see `src/__tests__/split.test.ts.AGENTS.md` |
| `src/__tests__/discipline-skill-text.test.ts` | Text guards (#S1-#S15, #S30, #S31, #S38, #S39) for adopted discipline rules: systematic-debugging loop… → see `src/__tests__/discipline-skill-text.test.ts.AGENTS.md` |
| `src/__tests__/doubt-review.test.ts` | doubt-driven-review wiring: `agents/doubt-reviewer.md` ships with `inherit_context: false` + no model;… → see `src/__tests__/doubt-review.test.ts.AGENTS.md` |
| `src/__tests__/crud.test.ts` | CRUD… → see `src/__tests__/crud.test.ts.AGENTS.md` |
| `src/__tests__/eval-fixture.test.ts` | E16-E17: answer-key schema, item mix, every location resolve… → see `src/__tests__/eval-fixture.test.ts.AGENTS.md` |
| `src/__tests__/files.ts` | Test helpers: `PKG`, `REPO`, `SKILL` paths, `read`, `guard(c… → see `src/__tests__/files.ts.AGENTS.md` |
| `src/__tests__/fixtures/legacy-ng-profile.mjs` | Test fixture profile (`parent: "angularjs"`): toolbar, strings, str()/label(key) dialect, classes, `hu` → see `src/__tests__/fixtures/legacy-ng-profile.mjs.AGENTS.md` |
| `src/__tests__/generic-skills.test.ts` | Generality gate: no pilot app/customer names or app conventi… → see `src/__tests__/generic-skills.test.ts.AGENTS.md` |
| `src/__tests__/guard.test.ts` | E1-E10, E20, X1-X2: `check-dest` refusals/allowances (incl. → see `src/__tests__/guard.test.ts.AGENTS.md` |
| `src/__tests__/ids.test.ts` | Review r4 B2: `next-id` starts at 001, persists, never reuse… → see `src/__tests__/ids.test.ts.AGENTS.md` |
| `src/__tests__/links.test.ts` | Use-case links: draft steps + ranked candidates, gate refusa… → see `src/__tests__/links.test.ts.AGENTS.md` |
| `src/__tests__/lint-cite.test.ts` | E1-E8, X1-X3: `lint-cite` multi-location `confirmed` cap (BV… → see `src/__tests__/lint-cite.test.ts.AGENTS.md` |
| `src/__tests__/lint-spec.test.ts` | E21-E24: `lint-spec` accepts cite-commented full form; rejec… → see `src/__tests__/lint-spec.test.ts.AGENTS.md` |
| `src/__tests__/package-wiring.test.ts` | E11-E13, E18, E19, E25: `pi.skills`, NOTICE credits, `npm pa… → see `src/__tests__/package-wiring.test.ts.AGENTS.md` |
| `src/__tests__/skill-text.test.ts` | E14-E15: every `prompts/`/`references/`/`scripts/` path in S… → see `src/__tests__/skill-text.test.ts.AGENTS.md` |
| `src/__tests__/ui-extract.test.ts` | UI extraction: ported plan/kit units (parseHtml lines, build… → see `src/__tests__/ui-extract.test.ts.AGENTS.md` |
| `src/__tests__/usage.test.ts` | Usage: draft over cp/UTF-16/CSV sources, gate refusals + `--… → see `src/__tests__/usage.test.ts.AGENTS.md` |
| `src/__tests__/variability.test.ts` | Variability: draft flags, gate refusals, UTF-16 cite, `--com… → see `src/__tests__/variability.test.ts.AGENTS.md` |
| `vitest.config.ts` | Package vitest config (node env, forks pool, `src/**/__tests__/**/*.test.ts`); collected by root `vitest.config.ts`. See change: add-reverse-spec-for-rebuild. |
