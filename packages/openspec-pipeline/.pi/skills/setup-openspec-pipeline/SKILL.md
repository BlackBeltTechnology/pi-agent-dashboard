---
name: setup-openspec-pipeline
description: Set up the portable OpenSpec pipeline in a project — detect the repo (remote, default branch, package manager, tools, worktreeInit hook, dashboard), recommend an isolation mode (worktree, branch, in-place), ask one question batch and write .pi/openspec-pipeline.json. Use for "set up the openspec pipeline", "configure ship-it", "openspec-pipeline config missing".
---

# Setup OpenSpec Pipeline

Writes `.pi/openspec-pipeline.json` for `plan-proposal`, `ship-it` and `ship-change`.
Detection is **read-only**; this skill **never runs the project's test, build,
harness or `worktreeInit` commands** — the first `ship-it` run triggers the trust
prompt for the written commands.

`CLI` below is `node "<skill directory>/../../../dist/cli.js"` — resolve
`<skill directory>` to this skill's directory. Never run it through a package runner (an unpinned registry copy could run instead of the installed one).

Run the steps in this order.

## Step 1 — Detect

```bash
node "<skill directory>/../../../dist/cli.js" detect --json
```

The JSON holds `remote` (`kind`: `github` | `gitlab` | `none` | `other`), `defaultBranch`,
`packageManager`, `testScript`, `buildScript`, `tools` (`gh`, `glab`, `docker`,
`openspec`), `worktreeInit` (`present`, `valid`, `trusted`), `dashboard`
(reachable) and `recommendation` (`mode`, `forgeKind`, `reason`). Trust of a
`worktreeInit` hook is read from the dashboard store only while the dashboard
answers — with no dashboard the hook counts as untrusted.

## Step 2 — Recommend a mode

Recommend `worktree` if a valid trusted `worktreeInit` hook exists, else `branch`
if a GitHub or GitLab remote exists, else `in-place`. (`detect` already computes
this as `recommendation.mode`.)

- Remote kind `other` (unrecognised host): do **not** guess `forge.kind`. Ask it in
  the batch; recommend `branch` only when a matching forge CLI (`gh` / `glab`) is
  installed and configured, else `in-place`.
- No remote: recommend `in-place`; `forge.kind` defaults to `none`.

## Step 3 — Ask once

Ask **all** decisions in **ONE** `ask_user` batch (a single call with several
questions), each pre-filled with the detected value:

1. base branch (`defaultBranch`)
2. isolation mode (the recommendation, with its `reason`)
3. test command and build/verify command (`testScript` / `buildScript`, via the
   detected `packageManager`)
4. harness (docker) — enable only when `tools.docker` is true and the project has one
5. review engines — local review model (`@review`) and remote engine (`coderabbit` | `none`)
6. forge — `forge.kind` (`github` | `gitlab` | `none`; asked explicitly for an `other` remote) and merge strategy
7. frontend — "Does this project have a UI?" When yes: enable `mockups.enabled`, ask the
   mockup index file (`mockups.indexFile`) and the project's mockup-loop command (the
   `mockups` section's command key). When no: `mockups.enabled: false`, nothing else asked.
8. documentation — "Does this project have user-facing documentation?" It is optional.
   When yes: ask the docs path (`docs.path`, a directory or glob, e.g. `docs/` or
   `packages/docs-site/src/content/docs/`) and set `docs.enabled: true`; offer to seed
   the matching `rules.proposal` / `rules.tasks` entries in `openspec/config.yaml`
   (a `Docs:` line in `proposal.md`, a `User documentation` task group), shown as a diff
   and written only on confirmation. When no: `docs.enabled: false`, no rules seeded.

When `ask_user` is unavailable, use the chat fallback: print the same questions as
one numbered list with the defaults and read the replies from the next message. Never
split the batch into several rounds.

## Step 4 — Write the config

Write `.pi/openspec-pipeline.json` from the answers, starting from the per-mode
example in `references/` (`worktree.json`, `branch.json`, `in-place.json`). Keep it
minimal: omit keys whose default is right. `in-place` implies no PR, no remote
review and no integrate — do not set contradicting keys.

If the file already exists: show a **diff** (existing vs new) and ask for
confirmation before replacing it; leave the file unchanged unless the user confirms.

## Step 5 — Validate

```bash
node "<skill directory>/../../../dist/cli.js" config --json
```

`config --json` must exit 0. On a non-zero exit show stderr, fix the offending key
and re-run; never leave an invalid config behind.

## Step 6 — Offer the `pi-spec-driven` Enable

Offer to enable the `pi-spec-driven` OpenSpec workflow schema through the dashboard's
Enable flow (Settings → OpenSpec → OpenSpec Workflow Schema, or
`POST /api/openspec/workflow-schema` with `{"cwd": "<project>", "action": "enable"}`).
This is an offer only; skip silently when declined or when the dashboard is unreachable.
This skill never edits the `pi-spec-driven` schema files itself.

## Step 7 — Optional `.pi/workflows/openspec.yaml`

Write `.pi/workflows/openspec.yaml` only when the dashboard reports workflow support
(`GET /api/workflows?cwd=<project>` answers 2xx) **and** the file passes the
`project-workflows` schema validation (re-read `GET /api/workflows?cwd=<project>` and
require no validation errors for it). When either condition fails, write nothing and
say why. The workflow file is unrelated to the `pi-spec-driven` OpenSpec schema.

## Step 8 — Missing-dependency report

Report, as a short list (never as a failure):

- the `eng-disciplines` package (`@blackbelt-technology/pi-dashboard-eng-disciplines`; supplies the default review rubric)
- the OpenSpec CLI (`tools.openspec` false)
- the forge CLI for the chosen `forge.kind` (`gh` for github, `glab` for gitlab)

End by telling the user the first `ship-it` run asks to trust the written commands.
