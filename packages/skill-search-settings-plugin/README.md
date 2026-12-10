# @blackbelt-technology/pi-dashboard-skill-search-settings-plugin

Dashboard settings section for the context manager's search-only skills feature, shown in
**Settings ▸ Library** beside Skill Atlas.

- Switch (`skills.enabled`), pinned-skill chips with a free-name input (`skills.pinned`) and the
  per-prompt hint switch (`skills.hint`); every key has a DEFAULT badge and a reset.
- `GET|PUT /api/plugins/skill-search-settings/config` read and write **only**
  `~/.pi/dashboard/context_manager.json`. The path never comes from request input. A write replaces
  just the `skills` object (other top-level keys such as the kernel `enabled` stay), atomically; a
  file that is not a JSON object is never overwritten (409).
- The picker offers global-scope skills from the server's resource scan; project skills are typed by
  name. Names failing pi's name rules are listed disabled with the reason.
- Changes apply to sessions started afterwards. A project `.pi/dashboard/context_manager.json` and the
  env var `PI_CONTEXT_MANAGER_SKILLS` override the global value per session.

Declares `requires.piExtensions: ["@blackbelt-technology/pi-dashboard-context-manager"]` (status
report, not a hard gate). Rollback: remove the `skills` object from the file or disable the plugin.
