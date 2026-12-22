# @blackbelt-technology/tix-api

The format of git-native tickets: a `tickets/` folder committed next to the code.

The package holds:

- `schemas/`: the initial JSON Schemas (2020-12), one per kind, plus the meta-schema a repo's own schemas must pass (`meta.json`) and the diagnostic catalogue (`rules.json`). A repo copies the eight kinds to `tickets/.schema/` and owns them from then on.
- `templates/`: `config.yaml`, the schema binding, the guide, and the lines for the root `.gitattributes` and `.lfsconfig`.
- the format core: a pure library that parses, folds, derives and checks a tree. It opens no file and no connection.

## Use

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
