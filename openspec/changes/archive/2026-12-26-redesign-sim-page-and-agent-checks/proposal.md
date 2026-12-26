# Proposal

## Why

Users can't follow what the Self-Improvement Memory (SIM) page shows, for two reasons.

**The page is hard to read.** Long names push the list over the details. An unapproved note is titled "(withheld problem)" although the page already has its name. The same notes appear in both Problems and Review, and nothing says what to do next.

**Its checks almost never give a result.** On the reference machine (2026-12-21), 73 of 74 stored automatic outcomes were `pending` and the other was `inconclusive`. SIM doesn't run a check. It waits for a later session to run the same command. A check that contains `&&` can never match, because commands are split on `&&` but the check is not: 2 of the 8 checks in this repository. Users can only wait, or answer without help.

## What Changes

- **One list, grouped by next step:** "Needs you", "Did these work?" and "Finished". The Problems and Review tabs go away. Settings opens from the page header.
- **A readable note:** problem, cause, what the agent changed, then "Did it work?". Results use plain words: worked, helped a bit, didn't work, can't tell. Hit rate and record IDs leave the page.
- **Real names:** an unapproved web-derived note shows its name. Notes hidden by the content screen stay hidden.
- **"Don't share":** a user can keep a web-derived note from agents. Today they can only approve it.
- **"Ask an agent to check":** a click starts a session that looks into one check and suggests a result with a reason. The user saves or ignores the suggestion.
- **"Let an agent fix it":** when a fix didn't work, a click starts a session that tries another fix. It is recorded as a second try under the same problem.
- **Confirmation for notes from elsewhere:** if a note was not recorded on this computer, or was changed since, the user confirms it before an agent acts on it.
- **Checks with `&&` can match** in later sessions, and a failure of a command that follows the check no longer counts as "didn't work".
- **"Observe now" moves to Settings** as "Read later sessions now", because it reads old sessions and runs no check.
- The sidebar tile is renamed "Agent fixes" and counts what needs the user.

Mockup: mockups/2026-12-21-sim-page-redesign (in this change)

### Non-goals

- Running checks automatically, either when a note is saved or on a schedule. The user declined this. An agent runs only after a click.
- Refusing notes whose check is unlikely to give a result. This was part of the same declined suggestion.
- Agent checks for user-wide (global) notes, which have no single project to run in, and for predictions that name an error instead of a command. The user answers those.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `self-improvement-memory-plugin`: page structure, plain result words, the "Don't share" decision, agent checks, agent retries, command confirmation; hit rate is no longer displayed.
- `self-improvement-memory`: a stored decision to keep a note from agents, and a task tool available only in sessions the user started to check or retry a fix.
- `self-improvement-observation`: stricter and wider command matching; check sessions don't count as evidence.

## Impact

- **Client:** `packages/sim-plugin/src/client/` (page, detail, drafts, sidebar tile, texts).
- **Server:** `packages/sim-plugin/src/server/` (agent session routes and tracking), `packages/shared/src/route-tiers.ts` (new routes at the `operate` tier).
- **Plugin trust:** `packages/sim-plugin/package.json` priority goes from 110 to 100, which is required to start sessions.
- **Extension:** `packages/sim-extension/src/` (review decision, grouping, matcher, observer exclusion, job tool, origin hash).
- **Records:** one new value in `.pi/sim/events/*.json`. An older version counts such a file as unreadable and keeps the note withheld.
- **Cost and safety:** each agent click uses tokens and may run a command written by another agent.
- **Tests:** `tests/e2e/sim-plugin.spec.ts` relies on the tabs and test ids that change.
- Docs: packages/docs-site/src/content/docs/openspec-packages/self-improvement-memory.mdx
- Docs: screens
- Docs: catalog

## Discipline Skills

- `security-hardening`: note text and commands from a repository are untrusted input to an agent session.
- `observability-instrumentation`: new endpoints start sessions; refusals and endings must be traceable.
- `doubt-driven-review`: the new stored event value is shared through git and hard to take back.
- `review-code`: before commit.
