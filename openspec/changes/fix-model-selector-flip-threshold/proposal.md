# Proposal

## Why

The `ModelSelector` dropdown opens downward even when the space below its
trigger can only fit its fixed parts (the default-model header, the
provider/Favorites row, the filter, the thinking-level chips and the optional
Model|Role tabs). The model list then shrinks to about one row and can't be used.
This happens only when the trigger has roughly 200–540px below it. That band is
common for the lower role rows in Settings. The cause: `ModelSelector` uses the
shared flip hook's default 200px threshold, but its fixed parts alone measure
191px on desktop and 224–238px on mobile. Spike (docker harness, Settings → Roles):
at 1280×1000 the panel got 204.5px below and showed 14px of list; at 375×800 it
got 224px and showed 0px of list.

## What Changes

- `ModelSelector` passes its own flip `threshold` to the shared popover flip
  hook. The value is the panel's worst-case fixed height plus the
  existing 260px list floor (`LIST_POPOVER_MIN_HEIGHT`). It is about 542px (282 + 260) and
  lives in one named constant.
- Result: when the space below can't hold the fixed parts plus a readable list,
  and there is more room above, the panel opens upward. Otherwise
  behaviour is unchanged (downward by default; the larger side wins).
- The shared hook, its 200px default and every other consumer stay unchanged.
- Mockup: skipped — placement-only fix, no visual design change.

Non-goals (decided):
- No hook-level option for the fixed-part height (option C was rejected in favour
  of a per-consumer constant).
- No "always open toward the larger side" (`threshold: Infinity`, option B was rejected).
  Accepted side effect: on viewports under about 560px tall, the ≈542px threshold behaves like B,
  and on taller ones any trigger below about the middle flips up.
- No change to the `CommandInput` composer dropdown or other list popovers.

## Capabilities

### New Capabilities

_None._

### Modified Capabilities

- `popover-viewport-positioning`: MODIFIED "Viewport-anchored popovers SHALL
  flip and clamp to stay on-screen". The 200px flip threshold becomes a
  default a consumer MAY override. The consumer table gains a Threshold column
  that also records the existing `ChatViewMenu` ∞ override. `ModelSelector`'s
  threshold = fixed chrome + 260 list floor, and its scenarios are added.

## Impact

- `packages/client/src/components/settings/ModelSelector.tsx`: the
  `usePopoverFlip` call gets a `threshold` option from a new named constant.
- Tests: `packages/client/src/components/__tests__/ModelSelector*.test.tsx`
  (placement under a stubbed trigger rect).
- Affected surfaces: every `ModelSelector` mount. That covers the Settings
  role/default-model pickers, the composer model · thinking chip, the spawn chip,
  `AgentSpawnPicker`, the OpenSpec launch-dialog "Runs with" row,
  `ModelProxySection`, `setup/ModelStep`, and the `ui:model-selector` primitive
  in the automation, blackhole, grammar, hermes-memory and roles plugin pages.
  The props contract is unchanged.
- No server, protocol or API change.
- Docs: none - placement bug fix; no documented behaviour, setting or screen changes.

## Discipline Skills

None apply: a client-only placement constant. No auth, untrusted input, latency
budget, endpoint or irreversible step. The doubt-review already ran in planning.
