# DOX — packages/sim-extension/src/core

pi-free SIM library (`./core` export). Plugin server, worker and CLI import it. See change: add-self-improvement-memory.

| File | Purpose |
|------|---------|
| `attempt.ts` | `createAttempt(input, ctx)` — ONE creation path (tool, plugin link, CLI link). Refuses caller `provenance`/`outcomes`/`trust`/…; `predicted` ≥1 (`signature` = `err:<tool>:<class>`, `oracle` project-only); files classify to one scope (else split / git-repo / non-harness errors); `problem {name,description}|{id}`; D8 write-time screen; system provenance (no absolute paths); record-time signature-frequency warning. `SimError`, `SIGNATURE_RE`. |
| `classify.ts` | `classifyHarnessEdit({toolName,input,isError,cwd}, agentDir)` (edit/write path, `skill_manage` writes → global) and `classifyFile(file,cwd,agentDir)`. Normalised keys: project rel-to-toplevel; global rel-to-agent-dir; skills → `skill:<name>@global|@project`. Non-root `AGENTS.md`/`*.AGENTS.md` and SIM's own store never harness. `skillManageKey`. |
| `config.ts` | Default project/global globs, web tools, budget 12 KB, N 20. `checkProjectGlobs` (literal `.pi/` segment or single toplevel file, no escape) / `checkGlobalGlobs` (literal first segment). `loadProjectConfig`/`loadGlobalConfig` (mtime+size cache → next edit sees saved config). `writeConfigPatch` atomic, keeps unknown keys, refuses invalid globs. |
| `delivery.ts` | `buildDelivery({scopeLabel, problems, editedKey, sessionProject, budget, nudge})`: framing + 8 `SIM_RULES` + withheld count + tiers (tier 1 = problems whose deliverable attempts list the edited key, full up to cap 2×budget, else newest attempts full + older summarised; rest full while ≤ budget, then one line each). `@project` skill keys tier-1 only for same project. `problemsBodyBytes`, `renderProblemFull/Line`, `renderAttemptFull`. |
| `drafts.ts` | Unlinked drafts `<agent>/sim/state/<sha1(toplevel)|global>/unlinked/<d-id>.json`: `writeDraft`, `listDrafts`, `readDraft`, `deleteDraft`, `resolveDrafts` (same session + listed path), `draftKey`, `draftsDir`. |
| `env.ts` | `agentDir()` (`PI_CODING_AGENT_DIR`), `gitInfo(cwd)` via shared `checkoutRoots` (5 s cache, `clearGitCache`), `gitHead`, scope roots (`<agent>/sim`, `<toplevel>/.pi/sim`), `projectKey`/`projectKeyOfCommonDir` (sha1 common dir), `draftKeyOfToplevel`, `realpathOr`. |
| `fsutil.ts` | `writeJsonAtomic` (temp + rename), tolerant `readJson`, `listJson`. |
| `glob.ts` | Minimal glob→RegExp (`**`, `*`, `?`, dotfiles) `matchesGlob`, `hasGlobChars`. |
| `ids.ts` | Lowercase monotonic ULID; `a-`/`e-`/`d-` ids; `ID_RE` `^[pade]-[0-9a-z]{8,32}$`; `problemIdOf(name)` = `p-`+sha1(normalised name)[:12]; `PROBLEM_ID_RE`; `sha1`. |
| `index.ts` | `./core` barrel (+ `runObservation`). |
| `link.ts` | `linkDraft` (draft → `createAttempt` with `trust:"user"`, draft provenance; draft deleted only after write), `dismissDraft`, `findDraft`, `listDraftsFor(cwd)` (toplevel + global keys), `parsePrediction`. |
| `outcome-store.ts` | Machine-local outcomes `<agent>/sim/state/<project-key|global>/outcomes/<aid>.json`: `outcomesDirFor`, `readOutcome`, `writeOutcome`. |
| `problems.ts` | Read model: `deriveProblems(scopeData, {screen, outcomes})` → `ProblemView[]` (merge-resolved membership, effective outcome manual > local auto > pending, status reverted/observed/pending, read-time screen + web-derived review → `deliverable`/`withheldReason`, header from earliest deliverable attempt, withheld problems). `hitRate`, `screenAttempt`, `outcomeDirLookup`. |
| `scope.ts` | `loadScope(scope, {agentDir, toplevel, homeDir})` → root, scopeKey, label, data, problems, outcomesDir. |
| `screen.ts` | D8 screen: injection markers, token secrets, value secrets (≥12 chars, letters+digits, no spaces), machine paths (home, agent dir, toplevel); optional untrusted-content-guard scanner (`loadContentScanner`). `screenText`, `screenFields`. |
| `signature-index.ts` | Per-project signature index `state/cache/index-<project-key>.json` (observer writes, record-time check reads; never JSONL). `signatureFrequency`. |
| `store.ts` | Immutable store `attempts/<a>.json`, `events/<e>.json`: `readScope` (validates, sorts, collects malformed), `writeAttempt`, `writeEvent` (validates; merge cycle refused), `mergeEdges` (greatest event id per `from`), `resolveProblemId` (cycle → smallest id). |
| `types.ts` | `sim/1` record shapes: `Attempt`, `Prediction`, `Provenance`, `SimEvent(Input)`, `AutoOutcome`, `OutcomeFile`, `Draft`, `OUTCOME_RESULTS`. |
| `view.ts` | `renderView`/`renderList`/`renderProblemDetail` for `sim view` + `pi-sim view`; withheld attempts → `{id, date, reason}` placeholder. |
