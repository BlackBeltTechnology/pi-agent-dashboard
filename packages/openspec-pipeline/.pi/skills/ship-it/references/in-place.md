# ship-it — `in-place` isolation

Read when `cfg.isolation.mode` is `in-place`: implement on the **current branch**,
no branch creation, no PR, no forge. `cli` = `node "<skill directory>/../../../dist/cli.js"`;
settings from `cfg.*`, config commands only through `cli exec`.

## Enter

`cli isolate enter --change <change>` — `--change` is **required** (no branch
template to derive it from). Refuses on a detached HEAD and, on first entry, on a
dirty tree. It records the entry record, including **`startRef`** = HEAD at first
entry. `{baseRef}` for this run is that `startRef`: the review diff range is
`startRef...HEAD`, so no remote is needed.

## Integrate (step 2.5)

Skipped — no remote, no base integration, no PR. `isolate integrate` prints that
and exits 0.

## Review and per-round commits

Step 4.5's per-round commits remain on the current branch. Nothing is squashed.

## Finish (ship-change)

`ship-change` skips integration, push, PR, CI and remote review (config forces
`forge.pr` false, `review.remote.engine` none, `git.integrate` none). It runs the
configured `verify` commands and gates, archives the change, and
`cli isolate finish --change <change>` makes **exactly one commit — the archive
commit** — on the current branch. It pushes only when `cfg.git.pushInPlace` is
true. No forge command is executed in this mode, and the harness (when
`harness.enabled`) is torn down first.

## Parallelism

None: one change at a time on the current branch.
