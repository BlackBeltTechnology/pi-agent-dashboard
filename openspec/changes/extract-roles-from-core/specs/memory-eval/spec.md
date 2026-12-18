# Spec Delta

## MODIFIED Requirements

### Requirement: The judge is versioned, cached, consented and fail-safe
The judge SHALL use the prompt `prompts/judge.v1.md` and SHALL issue two kinds of verdict: validity, once per case, and helpfulness, once per case and retriever output. The model SHALL be resolved from `--judge` by memory-eval's own local resolver (a standalone tool, no dashboard runtime and no import of a roles module from `packages/shared` or the roles plugin), with the same behaviour as before: a role (default `@review`) is looked up in `~/.pi/agent/providers.json#roles`, or a `provider/id[:thinking]` ref is used directly. Each call SHALL run with the work dir as cwd and the batch prompt on stdin, as:

```
pi -p --no-session --no-extensions --no-skills --no-context-files --no-tools --model <ref>
```

The `--model` value SHALL be a `provider/id[:thinking]` ref, never an `@role`. Before it is sent, case and retrieved text SHALL pass through a best-effort secret scrub, and SHALL be wrapped as delimited data with an instruction to treat it as data.

Verdicts SHALL be appended to `verdicts.jsonl`, keyed by kind, case id, case content hash, output hash (helpfulness only), prompt version, prompt file hash, scrub rule hash and judge model, where the output hash covers the retriever id, its version and its top 5. A verdict with an identical key SHALL be reused without a call.

A non-zero exit, a timeout or unparseable JSON SHALL fail the batch, which SHALL be retried once. A parseable answer missing some ids SHALL keep the present ids and retry only the missing ones once. Items that fail a second time SHALL be recorded as `unjudged` with the error, and SHALL NOT be cached. A validity-unjudged case SHALL be excluded from every denominator. A helpfulness-unjudged item SHALL be excluded from every helpfulness-based denominator.

Before the first remote call of a run, the CLI SHALL print the provider, the model, the number of items and batches, and the data classes sent. It SHALL then:
- require confirmation when run in a TTY without `--yes`;
- exit non-zero without any call when stdin is not a TTY and `--yes` is absent.

`--dry-run` SHALL make no calls. Every call SHALL be logged to the run's `judge-calls.jsonl` with its duration, exit code, outcome and payload hash.

#### Scenario: Judge argv
- **WHEN** the judge builds a model call
- **THEN** the argv is exactly `pi -p --no-session --no-extensions --no-skills --no-context-files --no-tools --model <ref>`, and the cwd is the work dir

#### Scenario: Cache hit
- **WHEN** `judge` runs twice on an unchanged run with the same judge model and prompt version
- **THEN** the second run makes no model call and reports every item as cached

#### Scenario: Changed output is re-judged
- **WHEN** a retriever's top 5 for a case changes between runs
- **THEN** only that (case, retriever) item is judged again

#### Scenario: Changed case content is re-judged
- **WHEN** a case keeps its id but its query changes
- **THEN** its validity verdict and its helpfulness verdicts are judged again

#### Scenario: Edited prompt re-judges
- **WHEN** `prompts/judge.v1.md` is edited without a version bump and `judge` runs again
- **THEN** every item is judged again

#### Scenario: Edited scrub rules re-judge
- **WHEN** a scrub rule is added and `judge` runs again
- **THEN** every item is judged again

#### Scenario: Provider failure
- **WHEN** the judge call exits non-zero twice for a batch (e.g. a billing error)
- **THEN** that batch's items are recorded as `unjudged` with the error text
- **AND** the report counts them separately and excludes them from every rate

#### Scenario: Malformed answer
- **WHEN** the judge returns JSON missing one case id, then does so again on retry
- **THEN** the present ids are recorded and the missing one is `unjudged`

#### Scenario: Secret scrub
- **WHEN** a case's context contains `Authorization: Bearer abc.def.ghi`, an `sk-` key, a JWT, `https://u:p@host`, `--token xyz` or `API_TOKEN=xyz`
- **THEN** the batch payload sent to the model contains `[REDACTED:` in each place, and contains none of the original values
- **AND** a 40-hex commit hash in the same context is not redacted

#### Scenario: Consent
- **WHEN** `judge` runs in a TTY without `--yes`
- **THEN** it prints the provider, model, item and batch counts and the data classes, and makes no call until the user confirms

#### Scenario: Non-interactive without consent
- **WHEN** `judge` runs with stdin not a TTY and without `--yes`
- **THEN** it exits non-zero before any model call

#### Scenario: Dry run
- **WHEN** `judge --dry-run` runs
- **THEN** it prints the plan and makes no model call

#### Scenario: Unknown role
- **WHEN** `--judge @missing` names no configured role
- **THEN** the command exits non-zero, naming the role and the providers file, before any call

#### Scenario: Role resolves without the dashboard or roles plugin
- **GIVEN** `providers.json#roles.review` is `anthropic/claude-x` and no dashboard server or roles plugin is running
- **WHEN** `judge` runs with the default `--judge @review`
- **THEN** the judge call uses `--model anthropic/claude-x`, exactly as before this change
