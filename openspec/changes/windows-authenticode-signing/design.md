## Context

Both Windows legs (`win32-x64`, `win32-arm64`) run on `windows-latest` in
`.github/workflows/_electron-build.yml`. Forge packages
`out/PI-Dashboard-win32-<arch>/`; the next step zips that directory and wraps it
with `electron-builder --prepackaged` into `PI-Dashboard-Setup-<ver>-<arch>.exe`,
a `.blockmap` and `latest.yml`. `publish.yml`, `ci-electron.yml` and `nightly.yml`
all call this workflow.

State of the SignPath organisation, read through its API on 2027-01-01:

| Item | Value |
|---|---|
| Organisation id | `f1957fe2-9a56-467e-b5c5-efd67196ed05` (an identifier, not a secret) |
| Project | `pi-agent-dashboard`, linked to the predefined `GitHub.com` build system |
| `test-signing` | valid, self-signed certificate, no approval |
| `release-signing` | invalid until the certificate arrives; 1 approval, origin verification, CI user only |
| Production certificate | `CsrPending`, subject `CN=SignPath Foundation` |
| Artifact configuration | placeholder for one bare PE file |
| Yearly quota | 48 GiB of artifacts, 48,000 signatures |

## Goals / Non-Goals

**Goals:**
- Signed app exe and installer on x64 and arm64.
- Update metadata that matches the signed bytes.
- A wrong or missing signature never reaches a GitHub Release.
- The full path can be rehearsed from a branch, without a tag or a release.

**Non-Goals:** see "Out of Scope" in the proposal.

## Decisions

### D1. SignPath Foundation instead of Azure Trusted Signing

It is free, already approved, and keeps the private key out of GitHub. The costs are
a publisher name that is not ours, and manual approval of every release.

### D2. Two signing stages in each leg

```mermaid
flowchart LR
  A[forge package] --> B[upload app exe]
  B --> C[SignPath: windows-app]
  C --> D[ZIP + NSIS build]
  D --> E[upload Setup.exe]
  E --> F[SignPath: windows-installer]
  F --> G[blockmap + latest.yml]
  G --> H[verify] --> I[upload electron-win32-arch]
```

The app exe must be signed before it is packed, and the installer can only be signed
after it exists. SignPath cannot open an NSIS installer to sign its contents.

Rejected: an electron-builder `sign` hook. SignPath's GitHub connector accepts only
artifacts uploaded by the workflow, which a hook in the middle of a build cannot provide.

SignPath signs on its own servers, so the arm64 files need no arm64 runner.

### D3. Intermediate artifacts are named `signing-input-win32-<arch>-{app,installer}`

`github-release` downloads every artifact of the run but attaches only
`electron-*/**/*`, so these names keep unsigned inputs out of the release. They are
kept for 1 day and use `overwrite: true`, so a failed leg can be re-run.

### D4. One input selects the policy; empty means unsigned

`_electron-build.yml` gets `windows_signing_policy` (string, default `""`) and the
optional secret `SIGNPATH_API_TOKEN`.

| Caller | Value |
|---|---|
| `publish.yml`, stable tag | `release-signing` when `vars.WINDOWS_SIGNING_POLICY` is set |
| `publish.yml`, prerelease | `""` |
| `nightly.yml` | `""` (signing every night would exhaust the yearly quota) |
| `ci-electron.yml` | dispatch input, default `none` |

A policy with no token is an error, never a silent unsigned build. In `publish.yml`
this check sits in `resolve`, before npm publish, next to the macOS secret check.
For stable tags it also rejects any value other than `release-signing`, so a
test-signed build cannot be released.

Until the production certificate is active the variable stays unset, and releases
ship unsigned as today.

### D5. Rehearsal is a separate uncached job in `ci-electron.yml`

`workflow-token-cache-contract.test.ts` forbids a job that can see a secret from
restoring the dependency cache, and `ci-electron.yml` uses that cache. So:

- `build`: unchanged, runs when `windows_signing` is `none`.
- `build-signed`: runs otherwise, `win32` legs only, `use_dependency_cache: false`,
  and receives only `SIGNPATH_API_TOKEN`.

A new workflow file was rejected: GitHub dispatches only workflows that already exist
on the default branch, so it could not be tried before merging.

### D6. Update metadata is rebuilt from the signed installer

A new script, `packages/electron/scripts/rebuild-blockmap.mjs`, calls electron-builder's
own `buildBlockMap(installer, "gzip", installer + ".blockmap")`. The existing
`scripts/merge-latest-yml.py --refresh` then updates size and sha512 in `latest.yml`,
as it already does for the macOS DMG. `publish.yml` still checks the result against
the installers before it uploads anything.

`buildBlockMap` is an internal module of `app-builder-lib`, so a test runs it on a
fixture and fails if an upgrade moves or changes it.

### D7. Verification depends on the policy

`packages/electron/scripts/verify-windows-signatures.ps1` checks the app exe in the
packaged directory, the one inside the ZIP, and the installer.

| Policy | Required |
|---|---|
| `release-signing` | status `Valid`, signer `CN=SignPath Foundation`, timestamp present |
| `test-signing` | signer is the test certificate, and status is not `NotSigned` or `HashMismatch` |

A self-signed certificate never reports `Valid` on a clean runner, so requiring that
for test builds would always fail. `Get-AuthenticodeSignature` only reads the file, so
it works for arm64 files on the x64 runner.

### D8. PE metadata

The Foundation requires one product name and one product version across signed files.
Today the installer carries `PI Dashboard` / `0.13.0`, and the app exe is configured
as `PI-Dashboard` / `0.13.0.<run>`.

- `win32metadata.ProductName = "PI Dashboard"` in `forge.config.ts`. The packaged
  directory and exe names do not change.
- For a plain `X.Y.Z` version, the Windows `appVersion` is `X.Y.Z`. `FileVersion` keeps
  the run number.
- Prerelease versions keep the four-integer `ProductVersion`, because the packager
  rejects SemVer suffixes. The two files therefore differ in rehearsal builds. These
  are not distributed.

Both SignPath configurations enforce name and version through a `productVersion`
parameter, which the workflow reads from the file it submits. For `release-signing`
the workflow first asserts that it equals the release version.

### D9. SignPath configuration is mirrored in the repository

The two artifact configurations, `windows-app` and `windows-installer`, are entered in
SignPath. Copies live in `.signpath/` so changes are reviewed with the workflow. Each
is a `<zip-file>` root holding one `<pe-file>`, because GitHub stores artifacts as ZIPs.

### D10. Approval time

Both stages wait inside the leg, and a GitHub-hosted job ends after 6 hours. Each
stage waits at most 2.5 hours. On timeout or denial the leg fails and no GitHub
Release is created. Re-running the failed legs starts new signing requests.

## Risks / Trade-offs

- **npm is already published when signing fails** → same exposure as any Electron leg
  failure today; re-run the failed legs.
- **First `release-signing` run would be a stable release** → rehearse once with
  `release-signing` from `ci-electron.yml` after the certificate is active.
- **SignPath outage** → clear `WINDOWS_SIGNING_POLICY` and ship unsigned.
- **Leaked CI token** → anyone with push access to the repository can read it through a
  workflow. It can only submit requests. `release-signing` also needs a verified GitHub
  build of this repository and a manual approval, so the approver must check the branch
  and commit of every request.
- **Single approver** → releases stop when Robert is away. A second approver can be
  added in SignPath.
- **Foundation rules also cover people** → every team member needs MFA on GitHub and
  SignPath. The GitHub organisation does not enforce it today.

## Migration Plan

1. Merge with signing off. Releases do not change.
2. Rehearse with `test-signing` from the branch, on both architectures.
3. Ask SignPath to review. They issue the certificate.
4. Rehearse once with `release-signing`.
5. Set `WINDOWS_SIGNING_POLICY=release-signing`. The next stable release is signed.

Rollback at any point: clear the variable.

## Rehearsal results

- Run 53186251403 (test-signing) failed on both legs: `Failed to retrieve GitHub App token`.
  The SignPath GitHub App must be installed on the organisation and not suspended, although
  SignPath documents it only for audit log evaluation.
- Run 53188795382 (test-signing), with the app installed for this repository only, passed on
  x64 and arm64. Signatures, ZIP content, blockmap and `latest.yml` were also checked on the
  downloaded artifacts. `contents: read` is enough for the workflow token.
- The four requests used 0.82 GB of the yearly 48 GiB quota.

## Open Questions

- The app requests write access to repository and organisation administration. The question to
  SignPath is what it is for, and whether the app may be suspended between releases.
- Is the policy text enough for SignPath? It is in `README.md`; the download section and
  footer of pi-dashboard.dev (`site/`) carry the attribution and link to it.
