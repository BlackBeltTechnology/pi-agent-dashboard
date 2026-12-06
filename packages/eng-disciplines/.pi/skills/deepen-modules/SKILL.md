---
name: deepen-modules
description: Survey a codebase area for shallow modules and report deepening candidates as a one-file HTML page in a private temp dir. Use on "find shallow modules", "deepen modules", "where is this code hard to test or navigate", "improve the architecture of X". Writes no source files; a picked candidate continues through interview-me and domain-glossary.
---

# Deepen Modules

> Adapted from `improve-codebase-architecture` and `codebase-design` in [mattpocock/skills](https://github.com/mattpocock/skills) (MIT). See the package `NOTICE`.

## Overview

Find places where a codebase is harder to change, test or navigate than it needs to be because its modules are **shallow** (a wide interface over little behaviour), and report deepening candidates the user can pick from. This skill is a **survey and report**: it writes no source files. Its only artifact is an HTML report outside the repository.

The architecture vocabulary (module, interface, depth, seam, adapter, leverage, locality) is defined in `REFERENCE.md` — read it before surveying and use it verbatim. Name domain concepts with glossary terms from the project glossary, never with your own synonyms.

## When to Use

- "Where is this area hard to test or navigate?", "find shallow modules", "deepen modules in X"
- A feature keeps touching many tiny files that always change together
- Before a larger redesign, to see which candidates are worth the effort

**When NOT to use:**

- You are cleaning up a specific diff or file without changing its shape — that is `code-simplification` (diff-scoped, behaviour-preserving), not an area-scoped redesign survey
- You already know the target design and want it implemented — implement it; this skill only surveys
- The code is a throwaway or about to be deleted
- You need to choose an interface for one new module — sketch two interfaces and compare (Design-It-Twice, see `REFERENCE.md`)

## Process

### 1. Read the project language and recorded decisions first

Before any survey, read:

1. The project glossary, using the `domain-glossary` lookup order: reuse an existing `docs/GLOSSARY.md` or `GLOSSARY.md` (prefer `docs/GLOSSARY.md` when both exist). No glossary is fine — continue without one.
2. `docs/adr/` if it exists.
3. Every `(durable)` decision in the active OpenSpec change's `design.md`, when one is in flight. If several changes are in flight and none is evident, ask which one (via `interview-me` or `ask_user`) instead of picking silently.

These are the project's language and settled choices. Use glossary terms for domain concepts and `REFERENCE.md` vocabulary for architecture concepts. Surface a candidate that contradicts a recorded decision only when the friction warrants revisiting it, and then mark its card with a warning callout that names the decision and says why reopening it is worth it.

### 2. Scope the survey

- If the user names an area, survey that area.
- If the user names no area, derive the scope from hot spots: run `git log --name-only` over recent commit history and rank directories by file frequency. Survey the top few; say which you chose and why.

### 3. Explore and apply the deletion test

Explore the scope through a fresh-context subagent when available (so the survey does not flood the main context), and inline otherwise. Ask it for suspected shallow modules: pass-through wrappers, one-method interfaces over trivial bodies, groups of tiny modules that are always edited together, seams with exactly one adapter.

Apply the **deletion test** (see `REFERENCE.md`) to every suspected shallow module: imagine deleting it. Record a verdict per candidate, using the definitions in `REFERENCE.md`: deleting it **concentrates** complexity (the complexity reappears, repeated, across its callers — the module earns its keep; leave it) or merely **moves** complexity (the module is a pass-through that hides nothing — shallow; a deepening candidate). Only candidates whose verdict is "moves" proceed. If no candidate qualifies, say so, write the report with an empty-result notice and no recommendation (see `REPORT.md`), and stop.

### 4. Write the report

Follow `REPORT.md` exactly: a private `mkdtemp` directory outside the repository, one `report.html`, one card per candidate, a top recommendation, no interfaces proposed yet. Print the absolute path and open it with the OS opener; headless runs only print the path.

Rules for the report:

- It carries file and module names and diagrams only. No source code, no snippets, no secrets, no credentials, no log excerpts.
- Create a private directory with `mkdtemp` under the resolved temp dir (`$TMPDIR`, else `/tmp`, else `%TEMP%`) and write `report.html` there. If the resolved temp dir lies inside the repository, skip it and take the next candidate. A timestamp is not an acceptable file name on its own: the path must be unpredictable.
- Never write the report inside the repository.
- Do not use the dashboard `canvas` tool: it only accepts paths inside the session cwd or loopback URLs, and the report lives outside the repository.

### 5. Present and hand off

Summarise the candidates in chat (name, badge, one line) and ask which to pursue. After the user picks one:

- Continue through `interview-me` to settle intent and scope. In an OpenSpec project the picked candidate becomes a new change (continue with the project's proposal workflow); otherwise it becomes the user's next task. This skill does not implement anything.
- Hand naming to `domain-glossary`: a deepened module named after a concept missing from the glossary, or a fuzzy term the survey stumbled on, is resolved there.

Independently of any pick: if the user rejects a candidate — or every candidate, without picking one — for a load-bearing reason (one a future survey would otherwise re-suggest), a record of that reason is offered as a decision record via `domain-glossary` — only when a future survey would need it, and only offered, never auto-written.

## Common Rationalizations

| Rationalization | Reality |
|---|---|
| "I'll just fix the obvious one while surveying" | This skill writes no source files. Report it; the user picks. |
| "Three tiny modules are always more modular" | Many shallow modules multiply interfaces without hiding anything. Run the deletion test. |
| "A seam here makes it testable later" | One adapter is a hypothetical seam. Two adapters make a real one. |
| "Include a snippet so the card is clearer" | The report carries names and diagrams only. Snippets may carry secrets. |

## Red Flags

- A candidate card with no deletion-test verdict
- Terms in the report that the glossary names differently
- A report path inside the repository, or a file named by timestamp alone
- An interface proposed in the report (that comes after the user picks)

## Verification

- [ ] The glossary, `docs/adr/` and `(durable)` decisions were read before surveying
- [ ] Every candidate has a deletion-test verdict
- [ ] `git status` shows no source file changed
- [ ] The report path is absolute, outside the repository, and was printed
