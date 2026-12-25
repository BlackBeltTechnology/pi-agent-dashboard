# @blackbelt-technology/tix

`tix`: git-native tickets on the command line. Tickets live in a `tickets/` folder next to the code and are committed with it. Every command is one operation of [`@blackbelt-technology/tix-api`](../tix-api/README.md).

The package also ships the `ticket-cycle` skill, which teaches an agent the lifecycle of a ticket: creating, claiming, review, archive, merges and config changes.

## Install

```sh
npm install -g @blackbelt-technology/tix
```

To give everyone in a repository the same version, choose it through npm:

- add the package as a devDependency, commit the lockfile, and run `npx --no -- tix <command>`; or
- run `npx -y -p @blackbelt-technology/tix@<version> tix <command>`.

`tix` enforces no version. It asks npm once a day, in the background, whether a newer one is published, and then prints one warning per command. `TIX_NO_UPDATE_CHECK=1` turns that off; it is also off with `--root` and in CI. When a new version needs a change of `tickets/.schema/`, adopt both in one commit.

Linux, macOS and Windows are supported. Node 22.19 or newer. `attach` and `fetch` need [git-lfs](https://git-lfs.com); nothing else does.

## Start

```sh
cd my-repo
tix init --prefix JNG          # creates tickets/, .gitattributes, .gitignore and .lfsconfig entries
$EDITOR tickets/config.yaml    # people, types, components, modules
tix new Task "Fix the login timeout" --priority High
tix claim JNG-1
tix move JNG-1 in-review
tix list --status in-review
tix search "login timeout"
tix validate
git add tickets && git commit
```

A second `tix init` only adds what is missing. `tix` never commits and never pushes; the only thing it stages is a file you `attach`.

`tix --help` lists the commands, `tix <command> --help` their flags. The full reference, with every error code, is [`references/commands.md`](.pi/skills/ticket-cycle/references/commands.md) of the skill.

## For scripts and agents

With `--json` every command prints one document:

```json
{"v":1,"ok":true,"command":"move","result":{"ticket":{"key":"JNG-1","status":"in-review"},"warnings":[]}}
{"v":1,"ok":false,"command":"show","error":{"code":"unknown-key","message":"there is no ticket JNG-9","details":{"key":"JNG-9"}}}
```

Warnings go to stderr. Exit codes: 0 success, 1 domain error, 2 `usage`, 3 `lock-busy`, 4 `external-tool` (git, git-lfs, the editor, a missing build), 5 `io`.

The JSON Schema of each result and of each error's `details` is exported: `@blackbelt-technology/tix/cli-schemas/show@1.json`, `…/error-conflict@1.json`. Load `common@1.json` beside them. Within version 1 they only gain optional fields.

`--root <dir>` (or `TIX_ROOT`) works on `<dir>/tickets/` without git, for example on a tree an importer wrote. `init`, `resolve`, `fetch` and `--base` need git.

## Who writes

The person is the first of: `--as <name>` or `TIX_PERSON` (a name of `people` or `bots` in `config.yaml`), the person with your login name as an alias, the person with your git user name as an alias, and else the git user name or login name as it is, with a warning.

The actor of an event is `PI_SESSION_ID` when it holds a session id and no person was named. **Every process started from a pi session inherits that variable**, a script you start there too. Use `--as` or `TIX_PERSON` when the change is a person's own.

## Editing

`tix edit KEY` changes fields by flag. In a terminal, without a field flag, it opens the ticket in `$EDITOR` (`vi` when unset). On Windows `EDITOR` must be set, and it must be a program: an editor that is a `.cmd` or `.bat` file (`code.cmd`) cannot be started. Use the flags there.

A ticket that somebody else changed while your editor was open fails with `stale`. Your text is kept, and its place is printed.

## Changing the config or a schema

`tickets/config.yaml` and `tickets/.schema/` are yours. Anyone may edit them; the change shows in the commit history. There is no migration:

1. Edit the file. A rename keeps the entry and adds the old name to `formerly`. A retirement sets `retired: true`.
2. `tix validate` lists every ticket that no longer fits.
3. `tix validate --fix` replaces former names. It reads the whole tree while it holds the write lock, so run it when no agent is writing. Use `tix edit`, `tix move` and `tix unlink` for the rest.

The resolution of a closed ticket is changed in place with `tix move KEY <its status> --resolution <name>`.

## Merging, and checking without CI

Merge the default branch into your branch, run `tix resolve`, stage the paths it prints, commit, and do what it lists as `to do`.

`tix` sets up no CI. Run `tix validate --base origin/<default branch>` before a PR is opened and again right before it merges, with the branch up to date. It is the only check that compares the branch with the default one, and it is best effort: the skill runs it, a change made without the skill may miss it.

An event dated in the future (some clock was wrong) has no `tix` command. Revert the commit that added it, in a PR.

## Attachments

`tix attach KEY <file>` stores the file with Git LFS and stages it. The bytes reach the LFS server with your `git push`. `tix fetch KEY <id>` downloads one file into place; a clone holds pointers only.

- **A pushed file is permanent.** Deleting it from an LFS server is hardly possible, so scan it for secrets and personal data before `attach`. Whoever runs the LFS server owns its quota.
- **When staging fails** (`external-tool`), the file and its row are kept, and the error prints the `git add -- <path>` that finishes the job. Commit only after it succeeded.
- **A separate LFS server** for the repository: `tix init --prefix JNG --lfs-url https://lfs.example.com/o/r.git/info/lfs`. The credentials for `git push` and `tix fetch` come from the git credential helper. The web page of the git host then shows pointers only. That server holds the only copy of the bytes, so it needs a backup of its own.
- **Line ends:** `tix init` writes `tickets/** text eol=lf`, so tickets keep LF on Windows too.

## Time limits

| Variable | Default | Meaning |
|---|---|---|
| `TIX_LOCK_TIMEOUT_MS` | 10000 | how long a write waits for another writer; 0 tries once |
| `TIX_LOCKED_GIT_TIMEOUT_MS` | 60000 | limit of each `git` call made while the lock is held |

Outside the lock `tix` sets no limit on `git` and `git lfs`: a large `fetch`, or the `git add` of a large `attach`, takes as long as it takes. The `git add` runs after the lock is released, so it blocks no other writer. A caller that needs a limit sets its own.

When `git` is stopped by the limit on Windows, it may leave `.git/index.lock` behind. `tix` names the file but does not delete it: remove it once no git process runs.

## Publishing

Every dashboard release publishes `tix` from `.github/workflows/publish.yml`, after `tix-api` and at the same version. The first version of a new package must still be published by hand, because npm only allows a Trusted Publisher on a package that exists: see `docs/publishing-plugins.md`.

`prepack` builds `dist/`. The dependency on `tix-api` is an exact version; the release bump keeps it exact (`scripts/sync-versions.js`).
