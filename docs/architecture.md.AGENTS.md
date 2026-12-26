# architecture.md — index

Full architecture reference (bridge + server + client, data flow, protocols; home frame + bridge protocol v1 (`.pi/home.json`, `/api/home/:dirId/*`, See change: add-welcome-tutorial); subagent dock background roster rows; bridge boundary strip + 64 MiB frame cap). → see `architecture.md.AGENTS.md`

- add-plugin-capability-routes: architecture.md gains `#### Capability routes` (one onRequest stamp after host gate; five admission checks read `request.capability`; verifier once; log hygiene; trust; sweep; `/apps/<appId>/` mounts + CSP) and `#### Plugin-context network APIs` (`registerCapabilityRoute`, `requestPrincipal`, `serveApp`, `dataDir`).
- port-blender-craft-skills: architecture.md gains `## Blender craft runner` (Python core + thin TS shell, uniform in/out path model, `_craft.zip` closure, manifest capability matrix, native backend rules incl. pid watchdog, sidecar one-backend-per-workflow; files `packages/blender/src/craft/*`, `_craft_boot.py`).
- centralize-notification-center: architecture.md gains `### Notification center (bell + panel)` (five sections, `notificationHistory` `sessionStorage` binding, toast wiring); header row and QuestionStack client bullets updated.
- redesign-sim-page-and-agent-checks: architecture.md gains `### Self-Improvement Memory: agent checks and sharing decisions` (D1 decline review event, D2 agent suggests / user writes, D3 one-writer job dir; screen beats review, id after every known review, `end.json` first writer, 15 s reload wait, checkout compare, `sim-job` entry + observer skip).
