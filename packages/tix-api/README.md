# @blackbelt-technology/tix-api

Git-native tickets: a `tickets/` folder committed next to the code, its format, and every operation on it.

The package holds:

- `schemas/`: the initial JSON Schemas (2020-12), one per kind, plus the meta-schema a repo's own schemas must pass (`meta.json`) and the diagnostic catalogue (`rules.json`). A repo copies the eight kinds to `tickets/.schema/` and owns them from then on.
- `templates/`: `config.yaml`, the schema binding, the guide, and the lines for the root `.gitattributes` and `.lfsconfig`.
- the ticket operations (`./api`): list, show, board, preview, search, new, claim, move, link, note, attach, edit, resolve, validate and the rest, as functions.
- the format core: a pure library that parses, folds, derives and checks a tree. It opens no file and no connection.

## Operations

```js
import { initTickets, openTickets, TicketError } from "@blackbelt-technology/tix-api/api";

await initTickets({ root: "/abs/repo", prefix: "JNG" }); // once per repository

const tickets = await openTickets({
  root: "/abs/repo",                  // any directory of the repository or of its submodules
  identity: { login: "ada" },         // writes only; or { person: "Ada Lovelace" }
});

const { key } = await tickets.new("Task", "Fix the login", { priority: "High" });
await tickets.claim(key);
const { ticket, warnings } = await tickets.move(key, "in-review", {}, { signal: AbortSignal.timeout(30_000) });
const { hits } = await tickets.search("login timeout", { filters: [{ field: "status", op: "eq", value: "in-review" }] });
```

- **Nothing is ambient.** Root, person, session, time limits and base ref are arguments. The API reads no environment variable, uses no current directory, prints nothing and makes no network request of its own. `git` and `git lfs` keep their own configuration and network access.
- **The handle holds options only.** There is nothing to close. Several handles, repositories and identities work side by side in one process.
- **`mode: "tree"`** works on a plain directory without git, for one writer. `init`, `resolve`, `fetch` and base refs need git.
- **Writes take a lock** that other processes and worktrees respect, and change the events and the derived files together. A write that fails restores every file, with three exceptions that say in `details` what they left: `attach` keeps the file and its row when `git add` fails (`retry`), `resolve` writes the settled tickets when only a field needs a human (`paths`), and a repair keeps what it fixed when other errors remain (`paths`). A write that is interrupted, by a crash or because another writer took the lock over, may leave some of its tickets written: the next write then fails with `conflict` and the cause `journal`, and `validate({ fixDerived: true })` completes the first one.
- **Nothing is committed.** Only `attach` stages its own file.
- **Failures are a `TicketError`** with a stable `code`, a `message` and `details`. Policy warnings are part of the result.
- **`signal` cancels** an operation until its first write to a ticket. From then on it completes.
- **`edit` with `expect`** (the `revision` of `show`) fails with `stale` when the ticket changed since. Comments and attachments do not count.
- **`search` needs no setup.** It keeps an index in the git directory of the checkout and brings it up to date itself.

### For a board

```js
const tickets = await openTickets({ root: "/abs/repo", mode: "tree" }); // reads need no identity

const { config, tickets: cards, unreadable, missing } = await tickets.board();
const changed = await tickets.board({ keys: ["JNG-7"] });                // after a file changed
const { show, partial } = await tickets.preview("JNG-7");                // when `show` is too large
```

- **`board`** returns the workflow a board needs (`config`: active states with their categories, labels, ranks, active priorities, former names) and one record per ticket, from one read. A record is the ticket's `list` entry plus `relationCount` and `commentCount`. `status`, `type` and `priority` are as written: look a former name up in `config.formerNames`.
- **Tickets without a record** are in `unreadable`. The reason never quotes the ticket. With `keys`, only those tickets are read, and a key without a folder is in `missing`.
- **A config that cannot be used** rejects with `validation-failed` and the same `details.cause` as a search.
- **`preview`** returns the description cut before 16,000 characters, the relations and the latest 20 comments, each cut before 4,000 characters and then marked `shortened`. `partial` says what is missing. A relation has its `url` only when its key is of another repository. It checks nothing against the events.

### In a server

- **Run `board` in a worker thread.** Tickets are read 32 at a time, but parsing some thousand of them keeps a thread busy for about a second. `board({ keys })` takes milliseconds.
- **Authorisation is yours.** The API checks the form of every value (keys, ids, paths, URLs, refs), never whether a user may do something.
- **Ticket text is untrusted.** Titles, comments and search snippets come from whoever could write to the repository. Escape them for a page, and mark them as data for a model.
- **Run `validate` and `resolve` on large trees in a worker thread.** The check of a tree is synchronous and takes seconds for some thousand tickets. `list` reads every ticket too, without blocking for long at a time. `show` and the other operations are short. `search` yields while it builds its index.
- **Terminate only workers that read.** A worker that is stopped while it writes keeps the lock for two minutes, and a write to several tickets then needs `validate({ fixDerived: true })`. Cancel writes with their `signal`.
- **Keep `tickets/` out of other text indexes**, such as a project knowledge base, so that tickets are found in one place.

Attachments need [git-lfs](https://git-lfs.com). Credentials come from the git credential helper of the LFS server.

## Format core

```js
import { checkTree, evaluateCondition, readFolderState, regenerate } from "@blackbelt-technology/tix-api";
import { parse } from "yaml";

const config = parse(configYamlText);

// The Markdown files of one ticket folder, derived parts recomputed. `null` = the file must not exist.
const { files, diagnostics } = regenerate({ "ticket.md": ticketMd, "events.jsonl": eventsJsonl }, config);

// The committed state, for filters and search weights.
const { state } = readFolderState(files, config);
evaluateCondition(state, { status_category: "done", rank: { lte: 3000 } });

// Every validity rule over a whole tree.
const problems = checkTree(adapter, trackedFiles, { base: { adapter: baseAdapter, trackedFiles: baseFiles } });
```

`checkTree` is synchronous and reads only through the `ReadAdapter` you pass:

```ts
interface ReadAdapter {
  read(path: string): Uint8Array;
  type(path: string): "file" | "directory" | "symlink" | undefined;
  size?(path: string): number;
  chunks?(path: string): Iterable<Uint8Array>;
}
```

Implement `size` and `chunks` when attachments may be downloaded, so that large files are not held in memory. A full check of a few thousand tickets blocks for seconds; run it in a worker inside a server.

Nothing here throws on bad input. Problems come back as `Diagnostic` objects with a stable `rule` from `RULES`.

When a repo has changed its `ticket.json`, pass its schemas to `regenerate` and `readFolderState` as `{ schemas: { ticket } }`. They place the derived keys among the repo's own. Views of a config or schema object are cached per object: pass a new object after a change, do not edit one in place.

Frontmatter needs a YAML 1.2 reader. PyYAML reads YAML 1.1 and turns `NO` into `false`.

## Publishing

This package is published by hand, never by CI. It is not in `PACKAGES` of `.github/workflows/publish.yml` and has no npm trusted publisher. A maintainer publishes the current lockstep version from the release commit:

```sh
cd packages/tix-api
npm publish --access public
```

`prepack` builds `dist/`. A release of the dashboard does not publish a new version of this package.
