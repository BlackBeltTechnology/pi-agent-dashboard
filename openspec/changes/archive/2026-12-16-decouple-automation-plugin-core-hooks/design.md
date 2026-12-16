# Design: Decouple Automation-Plugin Core Hooks

## Context

When `automation-plugin` was extracted, 3 core seams retained `"automation"` literals:
1. Event-seam cross-plugin emit allowlist (`plugin-event-seam.ts` + `server.ts` reading `"automation.action."` service entries).
2. Persisted session `kind: "automation"` hidden-run filtering (`session-meta.ts`, `types.ts`, `session-grouping.ts`).
3. Slot type `"automation-action-editor"` in `shared/dashboard-plugin/slot-{types,props}.ts`.

## Architecture

```mermaid
flowchart LR
  AP["automation-plugin"] -->|manifest servicePrefix + plugin slot| HOST["Generic Core Seams"]
  AP -->|stamps hiddenByDefault meta| META["session-meta / session-grouping"]
  FP["action-provider plugins"] -->|register service + plugin slot claim| HOST
```

### Key Decisions

1. **Event seam**: Replace the hardcoded `automation` branch in `plugin-event-seam.ts` with a generic manifest-declared `consumesServicePrefix` (or `ServerPluginContext` option) so `server.ts` passes provider manifests generically without naming `"automation.action."`.
2. **Session visibility**: Add a generic `visibility?: "hidden" | "shown"` (or `hiddenByDefault?: boolean`) field on session metadata so `session-grouping.ts` filters hidden background sessions without checking `s.kind === "automation"`. Persisted legacy `.meta.json` files with `kind` continue to be honored via a migration/normalizer owned by `automation-plugin` (or generic `s.hiddenRun`).
3. **Action-editor slot**: Support plugin-namespaced custom slots (`plugin:<owner>:<slot>`) in `slot-types.ts` / `slot-props.ts` so `automation-plugin` defines its own action-editor slot contract without core enumerating `"automation-action-editor"`.
