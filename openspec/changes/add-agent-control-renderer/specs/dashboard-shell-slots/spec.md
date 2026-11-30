## MODIFIED Requirements

### Requirement: Tool-renderer slot prop contract expanded with optional payload fields

The `tool-renderer` slot prop contract SHALL include all of the following:

- **Required** (unchanged): `toolName: string`, `toolInput: Record<string, unknown>`, `sessionId: string`.
- **Optional** (added by this change): `status?: "running" | "complete" | "error" | "elided"`, `result?: string`, `toolDetails?: Record<string, unknown>`, `images?: ChatImage[]`, `context?: ToolContext`.
- **Optional** (added by `add-agent-control-renderer`): `startedAt?: number`, the row's start time (epoch ms) as the reducer recorded it at `tool_execution_start`; absent when unknown.
- **Optional on `context`** (added by `decouple-plugins-from-core`): `send?: (message) => void`, the same sender the built-in renderers receive in `ToolContext`, so a plugin renderer (the moved `Agent` renderer) can send steer or resync messages. Absent when the shell has no sender.

Existing plugin claims that consume only the required core SHALL continue to work without changes. Plugin renderers MAY consume the optional fields to mirror the built-in renderer payload.

The slot SHALL NOT rename `toolInput` to `args` (the built-in renderers' field name); both naming forms continue to coexist (plugin slot uses `toolInput`, built-in renderers use `args`) to preserve backward compatibility of existing plugin claims (`demo-plugin`).

#### Scenario: Existing plugin claim continues to render after expansion

- **WHEN** a plugin that consumes only `toolName`, `toolInput`, and `sessionId` (the pre-expansion contract) is loaded
- **THEN** the plugin's renderer mounts and renders without TypeScript errors or runtime errors

#### Scenario: Plugin renderer consuming `result` and `status`

- **WHEN** a plugin renderer reads `result` to populate an output panel AND `status` to drive a loading spinner
- **THEN** the renderer receives both props from `ToolCallStep`'s mount call
- **AND** the values match what the built-in renderers receive for the same tool call

#### Scenario: Plugin renderer sends through the context

- **WHEN** the subagents plugin's `Agent` renderer reads `context.send` while mounted by `ToolCallStep` in a connected session
- **THEN** `context.send` SHALL be defined and SHALL be the function built-in renderers receive for that session
- **AND** a plugin renderer that never reads `send` SHALL compile and render unchanged

#### Scenario: Plugin renderer reads the row start time
- **WHEN** `ToolCallStep` mounts a plugin renderer for a row whose `startedAt` is set
- **THEN** the renderer SHALL receive the same `startedAt` value
- **AND** a renderer that never reads `startedAt` SHALL compile and render unchanged
