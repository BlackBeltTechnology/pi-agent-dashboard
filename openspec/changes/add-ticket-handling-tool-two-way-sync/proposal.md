> Companion of [`add-ticket-handling-tool`](../add-ticket-handling-tool/proposal.md) — implemented after it is complete; adds the two-way sync layer only.

## Why

`add-ticket-handling-tool` owns `ticket_search` for the complete local cycle: a `tickets/` tree that `tix` and a one-time Jira import write. Under the two-way sync design (S1–S10, see [`design.md`](design.md)), `tix pull` also writes GitHub and Jira text into the hub, comments can be deleted through tombstones, and `config.yaml` can declare `requires` + `features` that are newer than the installed tool. The base has no schema versions: it validates `config.yaml` against the repo's `tickets/.schema/config.json` after the bundled meta-schema check. If either check fails, the base reports "invalid, run `tix validate`" and runs no search, even when the real cause is an outdated tool. That handling and the base's untrusted-text rule do not cover these cases. The GitHub statuses and renamed/retired filter values are already base behaviour (template; "Filter values use current names"). This change adds what `ticket_search` needs when the sync layer is in use. It does not stand on its own: it builds on the shipped base.

## What Changes

The base change is **not** modified. This change adds a sync layer to `ticket_search`, implemented after `add-ticket-handling-tool` is complete. `ticket_search` stays a read-only consumer of files: it never writes and never runs `tix pull` / `tix push`.

- **Config read: compatibility before schema (sync-layer rule over base D11).** After the YAML parse, a probe reads only `requires` and `features` and calls the format core's `checkCompatibility(config)`. The extension takes no semver dependency, and the base has no config version to read. Only then does the base D11 check run: meta-schema check of `tickets/.schema/config.json`, then config validation. Under `compat`/`ro`, a failure of either check is a notice (`typo check skipped: tools outdated`), not an error, and the search runs. An outdated-tool cause is never reported as "config invalid, run `tix validate`". A config without `requires`/`features` is `ok` and gets the base behaviour.
- **Reader behaviour by class (sync-layer rule in place of the base's "newer config, no search").**
  - `ok`: search runs.
  - `compat`: search runs; first line says a newer ticket-cycle is required and results are complete.
  - `ro`: search runs; first line says some tickets may not show correctly.
  - `incompat`: **no search**, neither the repo schema nor the kb db is opened, and the line tells the agent not to answer ticket questions from `kb_search`.
  - Every case is a non-error result with `details.outdated = {class, required, bundled, features}` and `details.notice`. The probe runs before the kb gate check.
- **Unreadable tickets are left out (new).** Tickets whose state cannot be read for version/feature reasons (lazy upgrade) are dropped where the base reads folder state (base D5 step 1): with filters before the kb pool is formed (left out of the matching key set), without filters at collapse for hit folders. The result says `N ticket(s) left out: tools outdated (update to >=X)` and carries `details.omittedTickets` (capped at 20 keys). Malformed tickets stay as in the base requirement "Damaged tickets skipped" (omitted, per-ticket `details.diagnostics`, one warning line). Under key variant B, hits on provisional keys carry `details.provisional: true`.
- **Untrusted synced text, uniformly (new, on top of base "Untrusted ticket text").** There are no per-origin trust levels. The footer names GitHub/Jira as possible origins. Titles, assignees, labels and snippets are sanitised: control, ANSI and bidi/zero-width characters collapse to spaces, output is single-line, and the title is capped at 200 characters. This applies to both `condensed` and `json` output. Tool notices are fixed strings and never interpolate ticket text.
- **Deleted comments are not returned (new).** Once the index is fresh, a tombstoned comment's text is not returned. The tool relies on the derived `comments.md` omitting it; the text stays findable until a refresh completes. The base freshness pass does not bound that window when the kb gate is stale (base D4 runs no pass) or the pass exceeds the freshness budget; those results carry the stale line.
- **Renamed and retired states in filters: no sync rule.** The base requirement "Filter values use current names" covers them: a `formerly` value maps to the current name with a warning naming both, and a `retired: true` name is accepted. States the sync renames or retires are ordinary `formerly`/`retired` config entries. The earlier companion rule (warn with the rename target, never rewrite) is dropped.
- **Doctrine clause (new, on top of base "Doctrine").** The guideline and prompt snippet add: "tickets are the hub copy; remote (GitHub/Jira) changes appear after the next `tix pull` is merged". No last-sync time is shown, because sync state lives outside `tickets/`.
- **No sync data in the tool.** No sync key in `config.yaml` (or in its repo schema) and no per-ticket sync file (S3, S6). This resolves the round-2 CONFLICT ("Tickets config") and EXTEND ("Ticket folders only") without code.
- **No change** to `packages/kb`, `packages/kb-extension`, `packages/kb-plugin` or `kb_search`; no GitHub/Jira calls; no new package.

### Base interaction points

Base requirements/decisions the sync layer builds on or overrides when in use (by name; the base is not edited). Status feeds the shipping Open Question.

| Base requirement / decision | Sync-layer rule | Status |
|---|---|---|
| Tickets config (scenarios "Config fails its schema", "Repo config schema unusable"); D11 "Tickets config read in the extension" | Compatibility probe before the meta-schema check; class matrix; under `compat`/`ro` a schema failure is a notice, not invalid; no search only for `incompat` | Behaviour change: a config or repo schema written by a newer tool searches instead of failing |
| D4 "Freshness and query execution without a kb or kb-extension change" | Probe is step 0, before the kb gate; `incompat` returns before `openExisting` | Additive step; changes outcome only for configs the base rejects |
| D5 "Query plan" step 1 (folder state); requirement "Damaged tickets skipped" | Version/feature-unreadable tickets dropped with a counted notice | Behaviour change for those tickets (base: "Damaged tickets skipped" — omitted with a per-ticket diagnostic) |
| Untrusted ticket text; D6 "Result shape and untrusted data" | Footer wording names GitHub/Jira; sanitising; new `details` keys (`outdated`, `notice`, `omittedTickets`, `provisional`) | Footer text changes (visible output); sanitising and `details` keys additive |
| Filter values are validated; Filter values use current names | Relied on as written (`formerly` mapped with warning, retired accepted) | No change |
| Doctrine; D8 "Doctrine (T7)" | One clause (hub copy, `tix pull`) | Additive text |
| Weighting from search_weights; Closed tickets findable by title | No tool change; base template and fixtures already use the GitHub statuses | No change |
| Ticket folders only | Relied on as written: no per-ticket sync file exists | No change |
| Base test rows E40 / 6.59, E29 / 6.29, E31 / 6.31, E30 | Expected text differs with the sync layer (matrix, footer, doctrine clause, provisional keys under variant B) | Follows the points above |

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ticket-handling-tool` (introduced by `add-ticket-handling-tool`): sync-layer behaviour added on top of the completed base — compatibility probe and reader classes, unreadable tickets left out, deleted comments not returned, synced-text sanitising, doctrine clause. See Base interaction points.

Known state: this companion has no `specs/` yet, so `openspec validate add-ticket-handling-tool-two-way-sync --strict` fails. The `compat`/`ro` rule overrides the base requirement "Tickets config" ("no search SHALL run" for an invalid config or repo config schema); when this companion becomes a full change it SHALL carry a `## MODIFIED Requirements` delta on `ticket-handling-tool` for "Tickets config" (and the other behaviour changes in Base interaction points).

## Discipline Skills

- `security-hardening` — synced GitHub text and public JNG text (until the freeze) reach the model; sanitising, fixed-string notices and the uniform untrusted model are tested with injection fixtures.
- `doubt-driven-review` — the probe order (compatibility before schema, before the kb gate) and the "no kb fallback" hint for `incompat` are claims to verify by test (kb db not opened, message precedence).
- `observability-instrumentation` — new result details: `outdated`, `notice`, `omittedTickets`, `provisional`.

## Shipping

Group **Ticketing — two-way sync** (`ticketing-two-way-sync`).

0. `add-ticket-handling-tool` is complete and shipped first; this change is an additive layer on top of it.
1. `add-ticket-common-format-two-way-sync` lands before this change (`blocked_by: add-ticket-common-format-two-way-sync`, for `checkCompatibility`; this change has no `dependencies.yaml` yet; record the edge in one when this becomes a full change): feature catalogue, `checkCompatibility`, `requires`/`features`, tombstones (the GitHub statuses are already in the base template). Its carrier question (versioned `config@2`/`event@2` vs features) predates the base's removal of schema versions; see `design.md` Open Question 10. The config rule and the left-out rule depend on it.
2. `ticket-handler-cli-two-way-sync` (`tix feature`, `tix pull`/`tix push`) may run in parallel; the tool needs only the core.
3. How the sync layer ships against the published base (compatibility / versioning of the behaviour changes in Base interaction points) is an **open question** (`design.md` Open Question 9). There is no data migration and no schema of the tool's own.
4. `add-ticket-boardui-two-way-sync` ships the matching banner text: notices must use identical phrases across the tool, `tix` and the board.

No flag day: a repo that never declares a feature behaves as in the base.

## Impact

- `packages/ticket-cycle-extension/src/config.ts`: compatibility probe, feature-aware validation, message precedence (sync-layer rule over base D11).
- `ticket_search` module:
  - step 0 probe before `openExisting`;
  - folder-state step drops unreadable-by-version tickets;
  - result formatter adds sanitising, footer wording, `details.outdated`, `notice`, `omittedTickets` and `provisional`;
- Prompt snippet / guideline: one clause (hub copy, `tix pull`).
- Tests and fixtures:
  - compatibility matrix (`ok`, `compat`, `ro`, `incompat`, no `requires`/`features`, meta-schema or config-schema failure under `compat`/`ro`), with a spy confirming that `openExisting` is not called for `incompat`;
  - left-out ticket count;
  - injection (synced comment, newline/ANSI/bidi title, 10 KiB title);
  - tombstone after re-index.
- Base test rows whose expected text differs with the sync layer: see Base interaction points.
- Depends on the format core exporting the feature catalogue and `checkCompatibility`; the extension's lockstep versioning makes `bundled` the core version.
- Open Questions: `design.md` 1–4, 7–10 (5 and 6 settled by the base) (Q2 update-command string and Q4 tombstone rendering affect message and test text; Q9 shipping).
