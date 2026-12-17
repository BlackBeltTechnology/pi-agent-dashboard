## MODIFIED Requirements

### Requirement: Client SHALL render decorators in five named slots

The client MUST mount five slot components, each filtering `session.uiDecorators` by `kind` and rendering only matching descriptors:

| Slot component | Mount site | Filter |
|---|---|---|
| `FooterSegmentSlot` | `SessionHeader.tsx`, right of git info | `kind === "footer-segment"` |
| `AgentMetricSlot` | Inside `FlowAgentCard.tsx`, one per card | `kind === "agent-metric" && payload.agentId === card.agentId` |
| `BreadcrumbSlot` | Top of `FlowDashboard.tsx` | `kind === "breadcrumb"` |
| `GateSlot` | Inline in each `FlowLaunchDialog` item | `kind === "gate" && payload.flowId === item.flowId` |
| `ToastSlot` | `App.tsx`; renders through the shared notification stack (see `notification-stack`), no tray of its own | `kind === "toast"` |

`useMessageHandler.ts` MUST dispatch `ext_ui_decorator` (with or without `removed: true`) into a per-session reducer slot adjacent to the existing `uiModules` / `uiDataMap` state added by Phase 1. `removed: true` MUST delete the matching descriptor from the client state without affecting siblings.

`GateSlot` MUST grey out the matching `FlowLaunchDialog` item and render `payload.reason` as a hover tooltip when `available: false`. When two `gate` descriptors target the same `flowId`, the slot MUST render the most-restrictive aggregate: any `available: false` wins; reasons from all contributing descriptors are concatenated for display.

`BreadcrumbSlot` MUST render steps in the order declared by `payload.steps`. The active step (matching `payload.current`, or the first `status: "active"` step otherwise) MUST be visually highlighted; `status: "done"` steps MUST show a check; `status: "error"` steps MUST be rendered in an error style.

`ToastSlot` MUST push concurrent toasts into the shared notification stack without deduplication and auto-dismiss each toast after `payload.durationMs` (default 5000ms; `0` means sticky until manually dismissed). The slot MUST cap its simultaneously-rendered plugin toasts at 5; on overflow, its oldest visible toast MUST be evicted (FIFO). Banners from other sources do not count toward the cap. While Settings is open the plugin toasts dock with the rest of the stack. The server cache stores all toast descriptors regardless of the client display cap.

`AgentMetricSlot` MUST render `payload.text` directly under the matching `FlowAgentCard` (matched by `payload.agentId`). A descriptor whose `agentId` does not match any current agent MUST be silently ignored on the client without affecting other slots.

#### Scenario: Footer segment renders in session header
- **WHEN** `session.uiDecorators` contains `{ kind: "footer-segment", namespace: "judo", id: "model-state", payload: { text: "3 mut" } }`
- **THEN** `SessionHeader` renders "3 mut" in the footer-segment slot to the right of the git info

#### Scenario: Gate greys out flow launcher item
- **WHEN** a `gate` decorator has `payload: { flowId: "judo:save", available: false, reason: "Not in a judo workspace" }`
- **THEN** the matching `FlowLaunchDialog` item is rendered with disabled styling
- **AND** hovering the item shows the tooltip text "Not in a judo workspace"

#### Scenario: Toast auto-dismiss
- **WHEN** a `toast` decorator with `payload: { level: "info", message: "Done", durationMs: 1000 }` arrives
- **THEN** `ToastSlot` displays it in the notification stack and removes it after 1000ms

#### Scenario: Removed flag unmounts a single decorator
- **WHEN** the client receives `ext_ui_decorator { descriptor: {kind:"footer-segment", namespace:"judo", id:"model-state"}, removed: true }` and one matching descriptor is currently rendered alongside others
- **THEN** the matching descriptor is unmounted and other footer-segment descriptors continue to render unchanged

#### Scenario: Most-restrictive gate wins on collision
- **WHEN** two `gate` descriptors target the same `flowId` and one declares `available: false` while the other declares `available: true`
- **THEN** `GateSlot` renders the item in the disabled (unavailable) state with the reason from the unavailable descriptor
