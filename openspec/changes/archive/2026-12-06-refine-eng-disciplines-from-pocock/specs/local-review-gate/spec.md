## MODIFIED Requirements

### Requirement: The review rubric sweeps named defect classes

The `review-code` rubric SHALL name defect classes the reviewer sweeps across
the whole change, each with guidance on how to find its instances: spec and task
conformance; canonicalize before check; degenerate and boundary inputs;
stale state and reconciliation; error-path cleanup; shared-helper blast radius;
concurrency and interleaving; test fidelity to production wiring. The spec and
task conformance class SHALL cover requirements claimed but absent, behaviour
contradicting the stated intent, and behaviour the change adds that no requirement
or task asked for (scope creep); each such finding SHALL quote the requirement or
task line it is judged against. The rubric SHALL also state the fix protocol
(reproducing test first, smallest fix, sibling sweep, re-read of the fix against the
finding's class). The ship-it reviewer prompt SHALL require a per-class sweep
summary in the reply, and SHALL require a `## Spec conformance` block, placed before
that summary, that is always present: it lists the conformance findings, or the
single word `none` when there are none. Conformance findings SHALL NOT be merged
into or reranked against the other findings. Findings in that block SHALL use the
normal severity labels and `B<n>` ids, so routing is unchanged. The block is
detected by a line that is a markdown heading (level 1–6) whose text is `Spec conformance`, matched case-insensitively, trimmed, ignoring surrounding `*`, `_` or backticks and a trailing `:` (not fence-aware; a plain-text line without `#` does not match);
`parseReviewReply` SHALL expose that as `hasConformanceBlock`. A missing summary or
a missing conformance block SHALL be reported as a gap (a prose rule in the ship-it skill; no code path writes it) in the round's record and in
the step-4.5 report, and SHALL NOT by itself fail the checkpoint. Where the
`review-code` rubric is used inline outside the ship gate, its diff and
empty-diff-abort rules SHALL apply only to that inline use; the ship gate's own
Scope section (the three-dot range) SHALL take precedence when the rubric is inlined
into the gate prompt.

#### Scenario: Rubric names the classes and the protocol

- **WHEN** the `review-code` skill is read
- **THEN** it names each of the eight defect classes with sweep guidance
- **AND** it states the four-step fix protocol
- **AND** its conformance class names unrequested behaviour as a finding

#### Scenario: Reviewer reports per class

- **WHEN** the ship-it reviewer prompt is generated for any round
- **THEN** it requires a `## Spec conformance` block, then a per-class sweep summary, then a `BLOCKING_COUNT` line, then a `VERDICT: pass|block` line
- **AND** it requires the block to read `none` when there are no conformance findings

#### Scenario: Blocking conformance finding routes as blocking

- **WHEN** a reviewer reply lists `issue(blocking): B1` inside the `## Spec conformance` block
- **THEN** `B1` is counted as blocking exactly as it would be elsewhere in the reply

#### Scenario: Clean conformance block is not a gap

- **WHEN** a reviewer reply contains a `## Spec conformance` heading followed only by `none`
- **THEN** `hasConformanceBlock` is true
- **AND** no gap is recorded for the block

#### Scenario: A missing summary is not a failure

- **WHEN** a reviewer reply includes `BLOCKING_COUNT` but omits the sweep summary or the conformance block
- **THEN** the checkpoint routes findings normally
- **AND** the omission is noted in the round's record and the step-4.5 report

#### Scenario: Inlined rubric does not override the gate's diff scope

- **WHEN** the ship-it reviewer prompt is generated
- **THEN** the inlined rubric states that its diff and empty-diff-abort rules are for inline use only
- **AND** the prompt's Scope section still names the three-dot range
