## Why

`@fission-ai/openspec` is pinned at 1.14.3 in `packages/server/package.json:96`
and `packages/extension/package.json:60`. The latest release is 2.4.2
(2026-12-21). Three reasons to move:

- 1.14.3 pins `cross-spawn` 7.0.6 exactly (one critical and two high
  advisories). `bump-runtime-security-advisories` overrides it for pnpm only.
  npm installs and the Electron bundle ignore pnpm overrides and keep the bad
  copy. The last 1.x release (1.17.0) and 2.2.0 still pin 7.0.6; 2.3.0 is the
  first release with 7.1.2.
- Users who install OpenSpec 2.1 or newer themselves get global skills in
  `~/.agents/skills/`. The dashboard does not look there and wrongly reports
  "skills missing".
- There has been no 1.x release since 2.0.0 (2026-11-11).

The JSON the dashboard parses is unchanged. The breaking part is where skills
are installed, and the dashboard's own init call hits it (see design.md).

## What Changes

- Pin `@fission-ai/openspec` to exactly 2.4.2 in server and extension, with the
  release gate and QA version literals.
- **BREAKING** (upstream 2.0): the generated `/opsx-*` commands are gone. The
  `openspec-*` skills keep their names. Dashboard buttons already send
  `/skill:openspec-*`, so they keep working.
- **BREAKING** (upstream 2.0): generated skills move from `.pi/skills/` to
  `.agents/skills/`. **Update** in the dashboard moves a project's files; until
  then the old skills keep working.
- `POST /api/openspec/init` and the `project-init` skill pass
  `--scope project`. Without it, 2.x installs the skills into the user's home
  and the project still reads as "skills missing". Older CLIs without the flag
  and projects that chose global skills are handled.
- Readiness also accepts global skills in `~/.agents/skills/`.
- A failed `openspec update` shows the CLI's own message, also after **Update
  all projects** in Settings, which ignores failures today. 2.x can refuse an
  update when global skills were edited, and that message says what to do.
- Two more places learn the new skill folder. Without this, session cards stop
  showing the OpenSpec phase, and opening an OpenSpec skill from the Resources
  view fails with "path not in allowed resource location".
- This repo: commit `skillsScope: project` in `openspec/config.yaml`, ignore the
  generated `.agents/skills/openspec*`, make the `worktreeInit` gate accept
  either layout, and regenerate `openspec/schemas/pi-spec-driven`.
- Drop the `cross-spawn` 7.x override if the lockfile stays clean without it.
- Triage the `tar` 7 advisories that 2.4.2 brings in through `skills` 1.10.1.
- Out of scope, found while planning. Both are broken today and stay broken
  under 2.4.2, so each needs its own fix:
  - **Bulk archive** runs `openspec archive --completed`. Neither version has
    that flag, so the action always fails.
  - **Update** on a "skills missing" folder runs `openspec update`. With no
    skills present, both versions print "No configured tools found", exit 0 and
    write nothing, so the folder stays "skills missing".

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `openspec-cli-version-single-source`: no version number in the spec text; no
  `generatedBy` stamp (2.x does not write one); regeneration stays inside the
  checkout.
- `openspec-cli-session-provisioning`: no version number in the spec text.
- `openspec-readiness`: global skills count as present; init keeps skills in the
  project; update failures carry the CLI's message.
- `openspec-profile-config`: names the generated skills instead of the removed
  `/opsx:` files.
- `project-init-skill`: detects skills in all three locations and uses the new
  init flags.
- `proposal-attachment`: phase detection also recognises `.agents/skills/` and
  Windows paths.
- `file-read-api`: `.agents/skills/` files are readable resource files, but not
  links that lead out of that folder.

## Impact

- Dependencies: `packages/server/package.json`, `packages/extension/package.json`,
  `pnpm-lock.yaml`, `pnpm-workspace.yaml` (override). New transitive packages:
  `skills` 1.10.1 and `nostics` 1.4.0 (both MIT). No native code. The installed
  CLI tree grows from 17 MB to 22 MB.
- Node: the standalone extension needs 22.20 or newer (was 22.19). The server,
  this repo and the desktop app are not affected.
- Code: `packages/shared/src/platform/openspec.ts`,
  `packages/server/src/routes/openspec-routes.ts`,
  `packages/server/src/directory-service.ts`,
  `packages/shared/src/openspec-activity-detector.ts`,
  `packages/client/src/components/openspec/OpenSpecProfileSection.tsx` (tooltip,
  failed updates).
- Skills and texts: `project-init`, `pi-dashboard`,
  `fix-worktree-opsx-skills-not-created`, `packages/welcome` (3 languages).
- Scripts and QA: `scripts/verify-release-deps.mjs`, `qa/tests/12`, `13`, `15`,
  `tests/e2e/openspec-shared-skills-layout.spec.ts` and both
  `openspec-init-affordances-*` specs.
- Repo setup: `openspec/config.yaml`, `.gitignore`, `.pi/settings.json`,
  `openspec/schemas/pi-spec-driven/`.
- User projects: those with a generated `pi-spec-driven` schema show "outdated"
  once and offer the usual schema update.
- Active changes: 20 of 107 stop passing `openspec validate --strict`. No script
  or CI job runs strict validation on them (design D6).
- Related: `bump-runtime-security-advisories` lands first.
- Docs: packages/docs-site/src/content/docs/openspec-packages/openspec-settings.mdx
- Docs: screens (openspec-settings, because its tooltip text changes)
- Mockup: skipped - version bump; the UI edits are a dead command name removed from a tooltip and failed updates listed in the section's existing error box

## Discipline Skills

- `doubt-driven-review`: every OpenSpec workflow and card depends on this CLI,
  and the skill move changes files in users' projects.
- `security-hardening`: advisory triage, an init that must not write to the
  user's home, and a wider read allowlist.
- `stable-tests`: the affected tests spawn the real CLI.
- `review-code`: before commit.
