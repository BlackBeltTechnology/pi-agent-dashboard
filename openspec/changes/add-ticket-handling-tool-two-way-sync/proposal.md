> Companion of [`add-ticket-handling-tool`](../add-ticket-handling-tool/proposal.md) — implemented after it is complete; adds the two-way sync layer only.

## Why

`add-ticket-handling-tool` owns `ticket_search` for the complete local cycle: a `tickets/` tree that `tix` and a one-time Jira import write. Under the two-way sync design (S1–S10, see [`design.md`](design.md)), `tix pull` also writes GitHub text into the hub, comments can be deleted through tombstones, and `config.yaml` can declare `requires` + `features` that are newer than the installed tool. The base has no schema versions: the ticket API validates `config.yaml` against the repo's `tickets/.schema/config.json` after the bundled meta-schema check. If either check fails, the base tool reports "invalid, run `tix validate`" and runs no search, even when the real cause is an outdated tool. That handling and the base's untrusted-text rule do not cover these cases. The GitHub statuses and renamed/retired filter values are already base behaviour (template; `ticket-api` "Filter names follow the repository's config"). This change adds what `ticket_search` needs when the sync layer is in use. It does not stand on its own: it builds on the shipped base.

## What Changes

The base change is **not** modified. This change adds a sync layer to `ticket_search`, implemented after `add-ticket-handling-tool` is complete.

**Architecture decision 2026-12-22 (user).** The search runs in the ticket API (`tickets.search`, `add-ticket-api`), and the tool is a wrapper over it. So the compatibility probe and the leaving out of unreadable tickets run inside `tickets.search`; `ticket-handler-cli-two-way-sync` D14 owns that check. This change owns the message wording and the result `details` of the tool.

`ticket_search` stays a read-only consumer of files: it never writes and never runs `tix pull` / `tix push`.

- **Compatibility before schema (inside `tickets.search`).** After the YAML parse, the API reads only `requires` and `features` and calls the format core's `checkCompatibility(config, toolVersion)`; `@blackbelt-technology/tix-api` passes its own version. Only then does the base config check run: meta-schema check of `tickets/.schema/config.json`, then config validation. Under `compat`/`ro`, a failure of either check is a notice, not an error, and the search runs; the tool words it as `typo check skipped: tools outdated`. An outdated-tool cause is never reported as "config invalid, run `tix validate`". A config without `requires`/`features` is `ok` and gets the base behaviour.
- **Reader behaviour by mode (the API decides the mode, the tool words the message).** What each mode allows is the `search` column of the table in `ticket-handler-cli-two-way-sync` D14.
  - `ok`: search runs.
  - `compat`: search runs; first line says a newer tix is required and results are complete.
  - `ro`: search runs; first line says some tickets may not show correctly.
  - `incompat`: **no search**, the API opens neither the repo schema nor the ticket index, and the line tells the agent not to answer ticket questions from `kb_search`.
  - Every case is a non-error result. `compat`, `ro` and `incompat` carry `details.outdated = {mode, required, toolVersion, unknown}` and `details.notice`; both are absent for `ok`.
- **Unreadable tickets are left out (new).** Tickets whose state cannot be read for version/feature reasons (lazy upgrade) are left out by `tickets.search`, which returns them with the count. The tool's result says `N ticket(s) left out: tools outdated (update to >=X)` and carries `details.omittedTickets` (capped at 20 keys). Malformed tickets stay as in the base requirement "Damaged tickets skipped" (omitted, per-ticket `details.diagnostics`, one warning line).
- **Untrusted synced text, uniformly (new, on top of base "Untrusted ticket text").** There are no per-origin trust levels. The footer names GitHub/Jira as possible origins. Titles, assignees, labels and snippets are sanitised: control, ANSI and bidi/zero-width characters collapse to spaces, output is single-line, and the title is capped at 200 characters. This applies to both `condensed` and `json` output. Tool notices are fixed strings and never interpolate ticket text.
- **Deleted comments are not returned (new).** A tombstoned comment's text is not returned. The tool relies on the derived `comments.md` omitting it; the API updates its ticket index from the files at the start of each search. Only when that update is blocked can the text still be found; those results carry the "not up to date" line.
- **Renamed and retired states in filters: no sync rule.** `ticket-api` "Filter names follow the repository's config" covers them: a `formerly` value maps to the current name with a warning naming both, and a `retired: true` name is accepted. States the sync renames or retires are ordinary `formerly`/`retired` config entries. The earlier companion rule (warn with the rename target, never rewrite) is dropped.
- **Doctrine clause (new, on top of base "Doctrine").** The guideline and prompt snippet add: "tickets are the hub copy; GitHub changes appear after the next `tix pull` is merged". The tool deliberately shows no last-sync time; the board derives one from the pulled events (`add-ticket-boardui-two-way-sync` D4).
- **No sync data in the tool.** No sync key in `config.yaml` (or in its repo schema) and no per-ticket sync file (S3, S6). This resolves the round-2 CONFLICT ("Tickets config") and EXTEND (`ticket-api` "Only ticket text is searched") without code.
- **No change** to `packages/kb`, `packages/kb-plugin`, the kb extension or `kb_search`; no GitHub/Jira calls; no new package.

### Base interaction points

Base requirements/decisions the sync layer builds on or overrides when in use (by name; the base is not edited). Status feeds the shipping Open Question.

| Base requirement / decision | Sync-layer rule | Status |
|---|---|---|
| `ticket-api` "Invalid tickets config stops a search"; Tickets config (its wording) | Compatibility probe in the API before the meta-schema check; mode table; under `compat`/`ro` a schema failure is a notice, not invalid; no search only for `incompat` | Behaviour change: a config or repo schema written by a newer tool searches instead of failing |
| D12 "One call, and results instead of errors" | New rows: mode → first line; `tools-outdated` (`incompat`) → non-error result; tickets left out → counted line | Additive; changes outcome only for configs the base rejects |
| Requirement "Damaged tickets skipped" | Version/feature-unreadable tickets left out by the API; the tool shows a counted notice | Behaviour change for those tickets (base: "Damaged tickets skipped" — omitted with a per-ticket diagnostic) |
| Untrusted ticket text; D6 "Result shape and untrusted data" | Footer wording names GitHub/Jira; sanitising; new `details` keys (`outdated`, `notice`, `omittedTickets`) | Footer text changes (visible output); sanitising and `details` keys additive |
| `ticket-api` "Search filters", "Filter names follow the repository's config" | Relied on as written (`formerly` mapped with warning, retired accepted) | No change |
| Doctrine; D8 "Doctrine (T7)" | One clause (hub copy, `tix pull`) | Additive text |
| `ticket-api` "Search results are tickets" (weights), "Search by full title" | No tool change; base template and fixtures already use the GitHub statuses | No change |
| `ticket-api` "Only ticket text is searched" | Relied on as written: no per-ticket sync file exists | No change |
| Base test rows E40 / 6.59, E29 / 6.29, E31 / 6.31 | Expected text differs with the sync layer (matrix, footer, doctrine clause) | Follows the points above |

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `ticket-handling-tool` (introduced by `add-ticket-handling-tool`): sync-layer behaviour added on top of the completed base — messages and details for the modes and for tickets left out, deleted comments not returned, synced-text sanitising, doctrine clause. See Base interaction points.

Known state: this companion has no `specs/` yet, so `openspec validate add-ticket-handling-tool-two-way-sync --strict` fails. The `compat`/`ro` rule overrides `ticket-api` "Invalid tickets config stops a search"; the delta on that requirement belongs to the change that puts the check into the API (`ticket-handler-cli-two-way-sync`). When this companion becomes a full change it SHALL carry a `## MODIFIED Requirements` delta on `ticket-handling-tool` for the wording ("Tickets config", "Notices, warnings and errors") (and the other behaviour changes in Base interaction points).

## Discipline Skills

- `security-hardening` — synced GitHub text and public JNG text (until the freeze) reach the model; sanitising, fixed-string notices and the uniform untrusted model are tested with injection fixtures.
- `doubt-driven-review` — the probe order (compatibility before schema) and the "no kb fallback" hint for `incompat` are claims to verify by test (no hits returned, message precedence).
- `observability-instrumentation` — new result details: `outdated`, `notice`, `omittedTickets`.

## Shipping

Group **Ticketing — two-way sync** (`ticketing-two-way-sync`).

0. `add-ticket-handling-tool` is complete and shipped first; this change is an additive layer on top of it.
1. `add-ticket-common-format-two-way-sync` lands before this change (`blocked_by: add-ticket-common-format-two-way-sync`, for `checkCompatibility`): feature catalogue, `checkCompatibility`, `requires`/`features`, tombstones (the GitHub statuses are already in the base template). How the feature keys reach a tree, and whether `requires` and the classes survive, are its Open Questions 11 and 12. The config rule and the left-out rule depend on it.
2. `ticket-handler-cli-two-way-sync` lands before this change (`blocked_by: ticket-handler-cli-two-way-sync`): it puts the compatibility check into `packages/tix-api`, where `tickets.search` runs it. The tool does not need its `tix feature`, `tix pull` or `tix push`. `add-ticket-api` is complete before it. This change has no `dependencies.yaml` yet; record both edges in one when this becomes a full change.
3. How the sync layer ships against the published base (compatibility / versioning of the behaviour changes in Base interaction points) is an **open question** (`design.md` Open Question 9). There is no data migration and no schema of the tool's own.
4. `add-ticket-boardui-two-way-sync` ships the matching banner text: notices must use identical phrases across the tool, `tix` and the board.

No flag day: a repo that never declares a feature behaves as in the base.

## Impact

- `ticket_search` module: maps the mode, the code `tools-outdated` and the tickets left out to result lines; the result formatter adds sanitising, footer wording, `details.outdated`, `notice`, and `omittedTickets`.
- No config read, probe or semver compare in the extension: `tickets.search` does it (`packages/tix-api`, `ticket-handler-cli-two-way-sync`).
- Prompt snippet / guideline: one clause (hub copy, `tix pull`).
- Tests and fixtures:
  - compatibility matrix (`ok`, `compat`, `ro`, `incompat`, no `requires`/`features`, meta-schema or config-schema failure under `compat`/`ro`), with no hits for `incompat`; the order of the checks inside the search is tested with the API;
  - left-out ticket count;
  - injection (synced comment, newline/ANSI/bidi title, 10 KiB title);
  - tombstone, then search.
- Base test rows whose expected text differs with the sync layer: see Base interaction points.
- Depends on `tickets.search` returning `mode`, `required`, `unknown` and `toolVersion` (the version of `@blackbelt-technology/tix-api`), and the tickets left out.
- Open Questions: `design.md` 1–4 and 8–10 (5 and 6 settled by the base, 7 decided) (Q2 update-command string and Q4 tombstone rendering affect message and test text; Q9 shipping).
