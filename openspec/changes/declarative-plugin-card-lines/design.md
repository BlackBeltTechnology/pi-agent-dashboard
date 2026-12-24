# Design

## Context

- `calm-sidebar-and-session-header` adds `FactLine` to `packages/dashboard-plugin-runtime` and uses it for core facts. This change lets plugins fill it.
- Plugins already contribute folder menu items as data through a hook called from a mounted claim: `useFolderMenuItem` (`packages/dashboard-plugin-runtime/src/folder-menu-contributions.tsx:269`). Its registry is keyed by folder, and the plugin id is stamped from context, never read from the payload.
- Seven bundled folder sections render `SlotPill` (`packages/dashboard-plugin-runtime/src/SlotPill.tsx`), whose value is free markup in `children`, so the host cannot read it.
- `session-card-badge` claims mount in two places at once: on the session card and in the composer's Status group.
- `SlotPill` is a public v1 member of the host UI API, now at version 3.3.0 (`packages/shared/src/dashboard-plugin/host-api.ts:14`).

## Goals / Non-Goals

**Goals:**

- A plugin author writes one hook call and no styling.
- A claim keeps its slot, its predicate and its data hook.

**Non-Goals:**

- Removing `SlotPill` or any slot.
- Lines anywhere other than folders, worktrees, session rows and the composer's Status group.

## Decisions

**D1. The nearest host collects lines (durable).**
Context: the same claim can be mounted on a row and in the composer at the same time, and the host needs the lines of one surface only.
Choice: each slot consumer wraps its claims in a `FactLineHost`. `useFactLine(line)` registers with the nearest host through React context, removes the line on unmount, and returns whether a host took it. The plugin renders nothing when it returns true, and its own markup otherwise.
Rejected: a global registry keyed by folder or session, as the folder menu uses, because two mounts of one claim would overwrite each other; a pure function in the manifest, because plugins get their data from hooks.

**D2. The payload is data with a fixed shape (durable).**
Context: external plugins will depend on it, so it can grow but not shrink.
Choice: `{ id, icon, name, text, state?, summary?, onOpen?, actions?, more? }`, where an action is `{ id, label, onSelect, disabled? }` and `more` is `{ text, action?, waiting? }`. Invalid lines are dropped, unknown states become neutral, a third action is ignored; each case logs one development warning.
Rejected: a `ReactNode` value, because the host could not summarise, truncate or colour it; colours in the payload, because each plugin would drift again.

**D3. Hosts re-render only when a line changes.** The host keeps lines in a small store and compares them by content, so a plugin that builds a new object on every render causes no extra pass.

**D4. Tools summaries come from the plugin.** `summary` ("37 stale docs") is used while Tools is closed; without it the host shows name and text.

**D5. Minor API version 3.4.0.** The change only adds exports.

**D6. Worktree tools mount when a row is selected.** Their requests run then, not for every worktree row.

## Seams under test

- `useFactLine` with `FactLineHost`, rendered in a test (new: this is the public plugin contract). Catches validation, two surfaces, unmount, identity and fallback. Misses real plugin data.
- The host API surface snapshot. Catches accidental removal or renaming. Misses behaviour.
- Each plugin's section rendered in a host with a stubbed fetch. Catches texts, states and actions. Misses layout.
- `SessionList` rendered with the plugin registry. Catches order, Tools summary, visibility settings and markup fallback. Misses geometry.
- The running dashboard through Playwright. Catches fit at 280 px, keyboard order and touch size.

## Risks / Trade-offs

- [The payload turns out too small for some plugin] → markup keeps working, and optional fields can be added in a minor version.
- [A line registered after paint makes the row jump] → registration runs in a layout effect; loading lines hold their place under More only.
- [Twelve packages change] → each plugin is one task with its own tests, and a plugin that is not migrated still renders.
- [Healthy tools are less visible than tiles] → the closed line says how many there are; the docs page explains More.

## Migration Plan

Ship the API and hosts first; unmigrated plugins render as before. Then move plugins one by one. Rollback is a revert per plugin or of the whole change. External plugins need nothing until they want the new look; then they set the minimum host API to 3.4.0.
