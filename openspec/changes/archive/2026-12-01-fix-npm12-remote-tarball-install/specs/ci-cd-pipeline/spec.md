## ADDED Requirements

### Requirement: Published packages carry no remote-tarball or git dependencies

No non-private workspace `package.json` SHALL declare a dependency (in `dependencies`, `devDependencies`,
`optionalDependencies` or `peerDependencies`) whose spec is an `http(s):` tarball URL, a `git:`/`git+…` URL, a
`github:`/`gitlab:`/`bitbucket:` reference, or a `user/repo` shorthand. `scripts/verify-release-deps.mjs` SHALL enforce
this offline in CI and the release workflow. Third-party code available only outside the registry SHALL be vendored
into the owning package with a `PROVENANCE.json` whose per-file sha512 digests are verified in CI.

#### Scenario: Remote tarball dependency is added

- **WHEN** a workspace `package.json` gains `"xlsx": "https://cdn.sheetjs.com/xlsx-0.20.3/xlsx-0.20.3.tgz"`
- **THEN** `verify-release-deps.mjs` exits non-zero naming the package, the dependency and the spec

#### Scenario: Vendored file is edited

- **WHEN** `packages/server/vendor/xlsx/xlsx.mjs` differs from the digest in `PROVENANCE.json`
- **THEN** `check-advisory-triage.mjs --xlsx` exits non-zero naming the file

### Requirement: Packed install succeeds under npm 12 defaults

The reusable smoke workflow `_smoke.yml` SHALL include a job that installs npm 12, asserts
`npm config get allow-remote` is `none`, and runs the standalone packed-tarball install smoke without overriding
`allow-remote` or `allow-git`. The job SHALL be part of the release gate that `publish.yml` consumes.

#### Scenario: Install on npm 12 defaults

- **WHEN** the packed workspace tarballs are installed with `allow-remote=none`
- **THEN** the install completes without `EALLOWREMOTE` and pi-dashboard bootstrap reaches ready
