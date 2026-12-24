# Proposal

## Why

The dashboard writes pi's `settings.json` at every start when a bridge path changed, and on package cleanup. Three of its writers damage the user's file.

- **Lost settings:** when the file cannot be parsed, the startup writers treat it as empty and replace it, without a backup. One stray comma is enough. pi also rewrites the file in place, so a start at that moment can read half a file.
- **Permissions:** a `0600` file becomes `0644`.
- **Symlinks:** a linked settings file (dotfiles) becomes a regular file.

## What Changes

- The startup writers leave a file that holds no JSON object untouched and log an error. This reverses the earlier "start fresh" behaviour.
- They read and write under pi's settings lock, and keep the symlink and the permissions.
- Package cleanup uses the locked writer that Restore already uses.

## Capabilities

### New Capabilities

- `pi-settings-startup-writes`: rules for the synchronous writers of pi's settings.

### Modified Capabilities

- `package-health`: cleanup keeps the symlink and permissions.

## Non-goals

- Writers of project-level `.pi/settings.json`, and the Add-ons service.
- Repairing a broken settings file.

## Discipline Skills

- `security-hardening`: the file can hold credentials.
- `doubt-driven-review`: the code runs at every start.
