# observational-memory Specification

## Purpose
TBD - created by archiving change context-manager-blackhole-fork. Update Purpose after archive.

## Requirements

### Requirement: The fork records its provenance and what it shed
The fork SHALL live under `packages/context-manager/src/blackhole/` with upstream pi-blackhole v0.6.0's relative paths. Every `.ts` file there, tests included, SHALL start with one of: the forked-file header naming its upstream pi-blackhole path, version and the MIT licence; the pi-vendored header naming the pi version and source file and the MIT licence; or the new-file header stating it is not upstream code. `packages/context-manager/NOTICE` SHALL carry the upstream copyright notice. `src/blackhole/FORK.md` SHALL record the upstream commit, every upstream change between the previously imported tag and the current one with its disposition (adopted, adapted, or not applicable with a reason: a dropped module, or a non-source file such as docs, changelog or packaging), the kept LOC (files with the forked-file header) and dropped LOC per upstream directory, and every upstream test of a kept module that is not ported, with a reason tied to a dropped module or a named vitest 4 incompatibility and a follow-up. At least 95% of the upstream test files of kept modules SHALL be ported.

#### Scenario: Header on every file
- **WHEN** the provenance test scans `src/blackhole/`
- **THEN** every `.ts` file starts with the `Forked from pi-blackhole v0.6.0` header, the pi-vendored header, or the new-file header

#### Scenario: Ported test share
- **WHEN** the provenance test compares upstream test files of kept modules with ported ones
- **THEN** at least 95% are ported and each missing one is listed in `FORK.md` with its reason

#### Scenario: Shed LOC is current
- **WHEN** the kept-LOC test counts non-test LOC of files under `src/blackhole/` that carry the forked-file header
- **THEN** the count equals the kept total recorded in `FORK.md`
- **AND** none of `pi-base/`, `changelog/`, `om/status-bar.ts`, `om/inline-compaction.ts` exists under `src/blackhole/`

#### Scenario: Upstream delta is accounted for
- **WHEN** the fork is moved to a new upstream tag
- **THEN** `FORK.md` lists every upstream file changed since the previous tag with one disposition each, and every change to a dropped module (for example `om/inline-compaction.ts`) is marked not applicable with its reason

### Requirement: Config and state stay upstream-compatible
The fork SHALL read configuration from the same sources, in the same precedence, with the same keys, defaults and `PI_BLACKHOLE_*` overrides as upstream v0.6.0 (including `sessionFallback: false`, `subagentMemory: "off"`, per-model `cooldownMinutesTransient` defaulting to 5, `showPreCompactionMessage` read from the config file, and `PI_BLACKHOLE_SUBAGENT_MEMORY` / `PI_BLACKHOLE_SUBAGENT_MARKERS`), and SHALL NOT write the config file (no first-run defaults file, no legacy-migration write-back). It SHALL read and write the same pending, cooldown and debug files under `<agentDir>/pi-blackhole/`, and the same session custom entry types, custom message types and compaction `details` schema.

#### Scenario: Upstream state read by the fork
- **WHEN** a session was used with upstream pi-blackhole (pending file, cooldown file and `om.*` entries present) and is resumed with the fork active
- **THEN** the observer continues from the recorded coverage and `/context memory` shows the upstream observations

#### Scenario: Fork state read by upstream
- **WHEN** a session was used with the fork and is resumed with upstream pi-blackhole
- **THEN** upstream continues from the recorded coverage and its `/blackhole-memory` shows the fork's observations

#### Scenario: Coverage anchored at a custom message
- **WHEN** a session resumed with the fork holds a coverage marker that an upstream older than 0.5.19 anchored at a `custom_message` entry
- **THEN** the fork's observer re-observes the prefix up to that anchor exactly once, and a later turn does not re-observe it again

#### Scenario: Subagent memory defaults to off
- **WHEN** no config file sets `subagentMemory` and `PI_BLACKHOLE_SUBAGENT_MEMORY` is unset
- **THEN** the loaded config has `subagentMemory: "off"` and `sessionFallback: false`, and no file is written

#### Scenario: Project override
- **WHEN** `<cwd>/.pi/pi-blackhole-config.json` sets `observeAfterTokens` and the global file sets another value
- **THEN** the fork uses the project value

### Requirement: The fork registers only in active sessions and never collides with upstream
The fork SHALL register no `pi.on` handler of its own; its hook bodies SHALL run as context-manager chassis consumers. Its `recall` tool SHALL follow the kernel's tool lifecycle: registered only in sessions whose context-manager state is `active`, re-added to the active tools on resume, and removed on `active`→`refused`. Its commands SHALL be subcommands of `/context`: `compact [instructions]`, `memory`, `memory off|on`, `memory cleanup`, `recall`, `export`. Upstream's `/blackhole configure|settings|changelog` SHALL NOT be provided. Its headless export flag SHALL be `--context-export` with upstream's `--blackhole-export` argument grammar. In a session that is not `active`, a subcommand SHALL print the state and do nothing.

#### Scenario: Refused session
- **WHEN** pi-blackhole is installed and the context-manager flag is on
- **THEN** the session is `refused`, no fork hook body runs, no `recall` from the fork is registered, and upstream's `/blackhole` and `recall` work as before

#### Scenario: Recall after resume
- **WHEN** an active session that used `recall` is resumed with the context manager active
- **THEN** `recall` is in the active tools

#### Scenario: Observation toggle is session-scoped
- **WHEN** the user runs `/context memory off` in an active session
- **THEN** the observer stops launching for that session
- **AND** no config file is written, and the output names the dashboard setting for a persistent change

#### Scenario: Headless export
- **WHEN** `pi --context-export "days:7 mode:timeline out:<file>" --no-session -p` runs in an active project
- **THEN** `<file>` holds the same timeline export upstream's `--blackhole-export` produces for the same sessions

### Requirement: recall keeps upstream behaviour
The fork's `recall` tool SHALL accept upstream v0.6.0's parameters (`query`, `refs`, `source` with `"all"` or `"file"`, `page`) and return the same output as upstream v0.6.0 for the same session, including continuation hints, observation-source ids, sticky `mN` aliases and native 12-hex memory ids. Refs SHALL accept `#N`, `#N-M`, `#N:text`, `#N:path`, `mN` and 12-hex ids, and leading refs in a query SHALL scope the search. Every response SHALL be capped by `recallResponseMaxChars`. Parameters outside that set SHALL be handled as upstream handles them (ignored, not rejected). Entries already in the current model context window SHALL be omitted from refs and search results, with the omission reported as a count, failing open when the window cannot be determined. `/context recall` SHALL share the tool's service, grammar and budget.

#### Scenario: Drill-down parity
- **WHEN** a session whose entry `#3` was summarized away by a compaction is queried with `recall` `refs: "#3:text"` from upstream v0.6.0 and from the fork
- **THEN** both outputs are byte-identical and contain the body of `#3`

#### Scenario: Scoped search
- **WHEN** `recall` is called with `query: "#195 timeout"`
- **THEN** the search runs within `#195` and falls back to the active lineage only when that scope has no hit

#### Scenario: Live context is refused
- **WHEN** every requested ref is already in the current context window
- **THEN** `recall` returns the teaching note instead of the entries, and a mixed request renders only the older entries plus a count of the omitted live ones

#### Scenario: Former parameter is ignored like upstream
- **WHEN** `recall` is called with `query: "foo"` and the former parameter `mode: "touched"`
- **THEN** the fork's output equals upstream v0.6.0's output for the same call

### Requirement: The observer ignores pi's system-prompt entries
Session message entries with `role: "system"` (pi's persisted system prompt and its section patches) SHALL NOT count toward the observer's token thresholds or the token estimate used when no provider usage is available, and SHALL NOT be delivered to the observer. Coverage markers whose range starts at a system entry before the first delivered source SHALL stay valid.

#### Scenario: Large system prompt does not trigger the observer
- **WHEN** a fresh session has an 18k-token persisted system prompt and one small exchange well below the observer threshold
- **THEN** the observer does not run and no observation is recorded for the system entry

#### Scenario: Existing coverage starting at the system entry
- **WHEN** a session resumed with the fork has a coverage marker whose range starts at the leading system entry
- **THEN** the observer does not re-observe the prefix

#### Scenario: Mid-session section patch is not delivered
- **WHEN** a `role: "system"` sections patch entry is appended after several exchanges and the observer next runs
- **THEN** the patch is absent from the observer's input and its tokens are absent from the observer threshold count
