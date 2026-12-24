# Commands of `tix`

- [Commands](#commands)
- [Flags of every command](#flags-of-every-command)
- [Values](#values)
- [Results](#results)
- [Errors](#errors)
- [Environment](#environment)

`tix <command> --help` explains each flag. A flag marked `+` may be repeated. Quote texts with spaces. Put `--` before a text that starts with `-`.

## Commands

| Command | What it does | Flags | Result |
|---|---|---|---|
| `tix init` | create tickets/ in this repository; a re-run only adds what is missing | `--prefix <P>`, `--lfs-url <url>` | `init@1` |
| `tix new <type> <title>` | create a ticket in the initial state | `--parent <KEY>`, `--priority <name>`, `--component <name>` +, `--module <name>` +, `--label <name>` +, `--body-file <file>`, `--status <state>`, `--resolution <name>`, `--confirm-done`, `--base <ref>` | `new@1` |
| `tix list` | list tickets | `--status <state>`, `--type <type>`, `--parent <KEY>`, `--module <name>`, `--component <name>`, `--assignee <person>`, `--has-comments`, `--theme <theme>`, `--filter <field:op:value>` + | `list@1` |
| `tix search <query>` | search titles, descriptions and comments, best match first | `--status <state>`, `--type <type>`, `--parent <KEY>`, `--module <name>`, `--component <name>`, `--assignee <person>`, `--has-comments`, `--theme <theme>`, `--filter <field:op:value>` +, `--limit <n>` | `search@1` |
| `tix show <KEY>` | show a ticket with its history, relations, comments and attachments | none | `show@1` |
| `tix next` | take the next ready ticket: assign it to you and start it | `--component <name>`, `--module <name>`, `--backward` | `next@1` |
| `tix claim <KEY>` | assign a ticket to you and start it | `--force`, `--backward` | `claim@1` |
| `tix release <KEY>` | give a ticket back: no assignee, initial state | `--force` | `release@1` |
| `tix move <KEY> <status>` | move a ticket to another state | `--reason <text>`, `--resolution <name>`, `--of <KEY2>` | `move@1` |
| `tix link <KEY> [<KEY2>]` | link a pull request, a commit, a change or another ticket | `--pr <url>`, `--commit <repo@sha>`, `--change <name>`, `--path <dir>`, `--rel <relation>`, `--url <url>`, `--archived` | `link@1` |
| `tix unlink <KEY> [<KEY2>]` | remove a link, on both sides | `--pr <url>`, `--commit <repo@sha>`, `--change <name>`, `--path <dir>`, `--rel <relation>` | `unlink@1` |
| `tix note <KEY> [<text>]` | add a comment | `--body-file <file>`, `--theme <theme>` + | `note@1` |
| `tix attach <KEY> <file>` | attach a file through Git LFS, or a repo: or https: reference | `--type <mime>` | `attach@1` |
| `tix fetch <KEY> <id>` | download one attachment into place | none | `fetch@1` |
| `tix edit <KEY>` | change fields; without a field flag, in $EDITOR | `--title <text>`, `--type <name>`, `--priority <name>`, `--rank <n>`, `--parent <KEY>`, `--body-file <file>`, `--component <name>` +, `--add-component <name>` +, `--remove-component <name>` +, `--module <name>` +, `--add-module <name>` +, `--remove-module <name>` +, `--label <name>` +, `--add-label <name>` +, `--remove-label <name>` +, `--fix-version <name>` +, `--add-fix-version <name>` +, `--remove-fix-version <name>` +, `--set <key=value>` +, `--unset <key>` + | `edit@1` |
| `tix resolve` | settle the ticket files of a merge | `--base <ref>`, `--drop-event <KEY> <id>` +, `--reid <KEY> <id>` + | `resolve@1` |
| `tix validate [<KEY>]` | check all tickets, or one; --fix applies former names | `--base <ref>`, `--allow-import`, `--fix-derived`, `--drop-torn-line <KEY>` +, `--fix`, `--rename-key <role=key>` + | `validate@1` |

`link` and `unlink` take exactly one of `--pr`, `--commit`, `--change` and `--rel <relation> <KEY2>`. `--commit` and a ticket of another repository also need `--url`. A relation is written in both tickets. The parent is changed with `tix edit <KEY> --parent <KEY2>`.

## Flags of every command

| Flag | Meaning |
|---|---|
| `--json` | one JSON document on stdout; warnings still go to stderr |
| `--as <name>` | who writes: a name of `people` or `bots` in `config.yaml` |
| `--root <dir>` | use `<dir>/tickets/` without git. Not with `init`, `resolve`, `fetch` or `--base` |
| `--help` | result `help@1` |
| `--version` | result `version@1` |

## Values

- **`--filter <field>:<op>:<value>`** (`list`, `search`): fields `status`, `status_category`, `type`, `priority`, `assignee`, `reporter`, `components`, `labels`, `referenced_modules`, `rank`, `changes`, `created`, `updated`, `resolved`, `parent`, `has_comments`, `theme`. Operators `eq`, `in` (values split at commas), `exists` (`true`, `false`), and `gte`, `lte` for dates and `rank`. Every filter must match. Example: `--filter updated:gte:2026-11-01`.
- **`--set <key>=<value>`** (`edit`): one value, or a list `[a, b]`. An empty value clears the key.
- **List flags of `edit`**: `--label a --label b` replaces the list, `--add-label` and `--remove-label` change it, `--label ""` empties it.
- **`--body-file`**: a file, or `-` for standard input.
- **`attach`**: a file (stored with Git LFS and staged), `repo:<path>@<sha>`, or an `https:` URL. Scan a file for secrets and personal data first: a pushed object can practically not be deleted.

## Results

Schemas: `@blackbelt-technology/tix/cli-schemas/<name>@1.json`. Within version 1 they only gain optional fields, so ignore a field you do not know. Shared parts are in `common@1`.

- Every write returns `ticket` (key, title, type, priority, status, assignee, …) and `warnings`. `new` adds `key`, `note` the `id` of the comment, `attach` the `attachment`.
- `list`: `tickets`. `search`: `hits` with `snippet`, and `notices` about the index. `next`: `ticket` is `null` when none is ready.
- `show`: also `description`, `fields`, `events`, `relations`, `changes`, `prs`, `commits`, `comments`, `attachments`.
- `resolve`: `paths` to stage, `followUps` to do, `renumbered`, `dropped`, `reIded`.
- `validate`: `diagnostics` of severity `warning`, and `paths` written by a repair. An error makes it fail with `validation-failed`.
- `init`: `created`, `updated` and `skipped` paths.

## Errors

| Code | Exit | When | Then | `details` |
|---|---|---|---|---|
| `not-a-ticket-repo` | 1 | no `tickets/config.yaml` here | run in the repository, or `tix init` | `error-not-a-ticket-repo@1` |
| `usage` | 2 | a wrong argument, flag or value; `field` names it | correct the call | `error-usage@1` |
| `unknown-key` | 1 | there is no ticket `key` | check the key with `tix list` or `tix search` | `error-unknown-key@1` |
| `unknown-value` | 1 | `value` is no configured name, or a former one: `current` is its name now | use a name from `tickets/config.yaml` | `error-unknown-value@1` |
| `move-backward` | 1 | `claim` or `next` would move `key` back `from` … `to` … | ask the user, then `--backward` | `error-move-backward@1` |
| `create-done` | 1 | `new --status` names a done state | ask the user, then `--confirm-done` | `error-create-done@1` |
| `assigned-to-other` | 1 | somebody else (`assignee`) or another worktree has the ticket | ask the user, then `--force` | `error-assigned-to-other@1` |
| `no-identity` | 1 | nobody to write as, or an email address | set `--as <name>` to a name of `people` | `error-no-identity@1` |
| `lock-busy` | 3 | another process is writing (`pid`, `host`) | run it again | `error-lock-busy@1` |
| `stale` | 1 | the ticket changed since it was read | read it again, redo the edit | `error-stale@1` |
| `conflict` | 1 | `cause`: `merge` (from `resolve`), `journal` (an interrupted write) or `lfs-url` | `journal`: `tix validate --fix-derived`; `merge`: see SKILL.md | `error-conflict@1` |
| `validation-failed` | 1 | `diagnostics` lists every problem by `rule`; `paths` what a repair wrote already | see format.md and SKILL.md | `error-validation-failed@1` |
| `external-tool` | 4 | `git`, `git-lfs`, the editor or the build of `tix` failed | run `retry` when it is set; commit an attachment only after it succeeded | `error-external-tool@1` |
| `io` | 5 | a file could not be read or written | look at the message | `error-io@1` |
| `not-found` | 1 | no such change, attachment, link or file | check the name | `error-not-found@1` |
| `exists` | 1 | the attachment file is there already | run it again | `error-exists@1` |

## Environment

| Variable | Meaning |
|---|---|
| `TIX_PERSON`, `TIX_ROOT` | as `--as`, `--root`; the flag wins |
| `TIX_BASE` | as `--base` of `new` and `resolve`; the flag wins. `validate` compares only with an explicit `--base` |
| `PI_SESSION_ID` | recorded as the actor of a write, unless a person is named |
| `TIX_LOCK_TIMEOUT_MS` | how long a write waits for the lock (default 10000; 0 tries once) |
| `TIX_LOCKED_GIT_TIMEOUT_MS` | limit of each `git` call made under the lock (default 60000) |
| `TIX_NO_UPDATE_CHECK=1` | no outdated warning |
| `EDITOR` | used by `tix edit <KEY>` in a terminal only |
