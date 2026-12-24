# Proposal

## Why

Review of `warn-missing-plugin-bridges` left two comments.

- The locked writer of pi's `settings.json` creates its temporary file with default permissions and narrows them afterwards. For a private settings file, other local users can read the content for a moment.
- The doctor guide says to restart the dashboard after reinstalling a plugin, but sessions outlive a restart and keep running without the plugin.

## What Changes

- When the settings file exists, its temporary copy is created owner-only, then gets the file's own permissions as before.
- The doctor guide adds the session reload.

## Capabilities

### Modified Capabilities

- `pi-agent-settings-editor`: permissions of the temporary file.

## Non-goals

- Writers that do not use the settings lock (`bridge-register.ts`, `plugin-bridge-register.ts`, `atomicWriteJson`).

## Discipline Skills

- `security-hardening`: the file can hold credentials.
