# blender-companion-runtimes Specification

## Purpose
Pinned, integrity-checked, on-demand provisioning of the Sculta and Jolteon runtimes that pi-blender drives alongside its Blender WebAssembly runtime.

## Requirements

### Requirement: Pinned companion runtime identities
pi-blender SHALL accept exactly one pinned version of each companion runtime:
- Sculta: one native release archive per supported platform, plus the npm `sculta-3d` WebAssembly package;
- Jolteon: one archive per runtime-asset target, from this repository's `jolteon-runtime-<version>` release.

Every archive SHALL be pinned by URL, exact byte size and a sha512 recorded in the package. No registry or release metadata SHALL be consulted at run time.

#### Scenario: Tampered archive
- **WHEN** the downloaded Sculta archive's sha512 differs from the pin
- **THEN** provisioning fails with `integrity-mismatch` and nothing is committed to the cache

#### Scenario: Oversized body
- **WHEN** the server sends more bytes than the pinned size
- **THEN** the download is aborted with `download-failed`

### Requirement: Sculta native first, WebAssembly fallback
Sculta SHALL use the pinned native archive when one exists for the host platform and architecture. Otherwise, or when `SCULTA_FLAVOR=wasm` is set, it SHALL use the pinned `sculta-3d` WebAssembly package, run with the Node executable that runs pi-blender. `SCULTA_FLAVOR` other than `native` or `wasm`, or `native` on a platform without a native archive, SHALL fail provisioning with `override-invalid` naming the value. The provisioning report SHALL name the flavour (`native` | `wasm`).

#### Scenario: Apple silicon
- **WHEN** Sculta is provisioned on darwin-arm64
- **THEN** the report shows flavour `native`

#### Scenario: Windows
- **WHEN** Sculta is provisioned on win32-x64
- **THEN** the report shows flavour `wasm` and `sculta_eval` works

#### Scenario: Unknown flavour
- **WHEN** `SCULTA_FLAVOR=gpu` and `pi-blender ensure --only sculta` runs
- **THEN** it exits `69` naming `override-invalid` and `gpu`

#### Scenario: Forced WebAssembly flavour
- **WHEN** `SCULTA_FLAVOR=wasm` is set on darwin-arm64 and Sculta is provisioned
- **THEN** the report shows flavour `wasm`

### Requirement: Lazy companion provisioning
No companion runtime SHALL be downloaded before the first call that needs it, or an explicit `pi-blender ensure`. Sculta tools and `pi-blender sculta` need Sculta. Jolteon renders and `pi-blender jolteon` need Jolteon. Concurrent first calls in one process SHALL share one download.

#### Scenario: Sculta call does not fetch Jolteon
- **WHEN** the cache is empty and only `sculta_eval` is called
- **THEN** the Sculta runtime is cached and no Jolteon or Blender runtime is downloaded

#### Scenario: Concurrent first calls
- **WHEN** two first calls needing Sculta arrive together with an empty cache
- **THEN** the archive is downloaded once and both calls succeed

### Requirement: Safe companion extraction
Archives SHALL be extracted from an allowlist of member paths only, rejecting absolute paths, `..`, links and device entries with `unsafe-archive`. Executable permission SHALL be set by pi-blender on the allowlisted executables only.

#### Scenario: Path traversal entry
- **WHEN** an archive (with a matching pin, in a test) contains the member `../evil`
- **THEN** provisioning fails with `unsafe-archive` and nothing is written outside the staging dir

### Requirement: Atomic, per-flavour companion cache
The runtime SHALL be committed by atomic rename under `<PI_CODING_AGENT_DIR or ~/.pi/agent>/tools/<sculta|jolteon>/<version>-<flavour>/` (`SCULTA_HOME` / `JOLTEON_HOME` replace `<…>/tools/<runtime>`), with a stamp of every file's size and sha256. Different flavours SHALL never share a directory. Two processes committing the same flavour SHALL both end with the valid cache.

#### Scenario: Flavours coexist
- **WHEN** Sculta is provisioned native, then with `SCULTA_FLAVOR=wasm`, then native again
- **THEN** the third run downloads nothing and both flavour directories are intact

### Requirement: Native executables verified before first start
Before a server or CLI process first starts a cached native companion executable, it SHALL verify that file's sha256 against the stamp. On mismatch it SHALL delete the version directory and re-provision.

#### Scenario: Same-size tampering that still runs
- **WHEN** a cached `sculta-mcp` was replaced by a working binary of the same size and a new server makes its first Sculta call
- **THEN** the cache is re-provisioned before any child starts

### Requirement: Cache repair
A cache whose stamp does not match the pin, or whose files differ in size from the stamp, SHALL be re-provisioned before use. When a cached Sculta child or Jolteon process fails to start, every stamped file SHALL be re-hashed, and on any mismatch the version directory SHALL be deleted so the next call re-provisions.

#### Scenario: Truncated cached binary
- **WHEN** a cached `sculta-mcp` binary is shorter than its stamped size
- **THEN** the next Sculta call re-provisions before starting the child

#### Scenario: Same-size corruption
- **WHEN** a cached `jolteon` binary was overwritten with garbage of the same size and a render fails to start it
- **THEN** the version directory is deleted and the next render re-provisions

### Requirement: Executable overrides
`SCULTA_BIN` (a directory holding both `sculta` and `sculta-mcp`, with `.exe` on Windows; it wins over `SCULTA_FLAVOR`) and `JOLTEON_BIN` (the `jolteon` executable) SHALL bypass download and use the given files unchanged. A missing or non-executable override SHALL fail provisioning with `override-invalid` naming the path. MCP tools SHALL report it as `provision-failed`, with `override-invalid` in the message. Overrides are never hashed or deleted.

#### Scenario: Locally built Jolteon
- **WHEN** `JOLTEON_BIN` points at a locally built `jolteon` and `render` is called
- **THEN** that binary renders and nothing is downloaded

#### Scenario: Bad override
- **WHEN** `SCULTA_BIN` names a directory holding `sculta-mcp` but no `sculta`
- **THEN** `pi-blender ensure --only sculta` exits `69` naming `override-invalid` and the missing `sculta`

### Requirement: Licences travel with the runtime
Each committed companion runtime SHALL keep the licence files its archive contains. The pin SHALL record the licence identifier and upstream licence URL for archives without one. The provisioning report SHALL name each licence: Sculta `GPL-3.0-or-later`, Jolteon `MIT`. The pi-blender npm package SHALL contain no Sculta or Jolteon code, binaries, tool descriptions or schemas copied from them.

#### Scenario: Packed package
- **WHEN** the pi-blender package is packed
- **THEN** the tarball holds no `sculta`, `sculta-mcp`, `jolteon` or `.wasm` file
