# Warn about plugin bridges missing from pi's packages[]

## Why

When a plugin bridge is registered with the dashboard but absent from pi's `packages[]`, every new session runs without that plugin and nothing says so (#1362). `fix-plugin-bridge-entry-loss` removed the known causes inside the dashboard; another program can still write a stale list.

## What Changes

- `GET /api/packages/health` also returns `missingBridges`.
- New `POST /api/packages/restore-bridges` puts the missing entries back, after a backup.
- Settings → Add-ons → Needs attention lists the missing plugins with a **Restore** button and counts them in the badge.
- Doctor gets a "Plugin bridges" row.

Decision (owner, 2026-12-24): warn and offer a repair. The dashboard does not rewrite pi's settings unprompted while running, so it cannot undo a deliberate removal or fight another writer.

Out of scope: automatic repair, and project-level `.pi/settings.json`. The check runs when Settings or Doctor is opened; it does not watch the file.

## Impact

- Compatibility: one added optional response field and one added route. Nothing is reported while `PI_DASHBOARD_DISABLE_PLUGIN_BRIDGE_PACKAGES_WRITE=1`, or for a bridge whose file is gone.
- Security: the new route needs the `operate` tier like the cleanup route, takes no input, and is not exposed as an MCP tool.
- Migration: none. Rollback: revert the commit.

## Discipline Skills

- `review-code`: before commit. `security-hardening` does not apply: the route takes no input and reuses the existing tier gate.
