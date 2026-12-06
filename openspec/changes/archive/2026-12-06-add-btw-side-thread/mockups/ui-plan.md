# UI plan: add-btw-side-thread

Mock: `mockups/2026-12-05-btw-side-thread/mock.tsx` (live components, mock site :5299).
Mode: anti-slop-redesign `preserve` (the main composer, Steer/Queue control and existing dock lanes are protected).

## Surfaces → components → tokens

| Surface | Built from | Tokens |
|---|---|---|
| Dock lane "Side thread" (A, C) | real `ComposerDock` + a `DockLane` object (mock reuses key `context`; promote adds `btw` to `DockLaneKey` / `DOCK_LANE_ORDER`) | lane chrome inherited |
| Editor-pane tab (B, C) | real `SplitWorkspace` + real `EditorTabs` (`viewer: "plugin"` tab, `pluginLabel` = "Side thread") | pane chrome inherited |
| Thread transcript | user bubble = ChatView user-bubble classes; assistant = plain prose | `--text-primary`, `--text-secondary`, `--bg-tertiary` |
| Copy marker | one muted line under the header | `--text-tertiary` |
| Stale banner | notice row | `--tint-orange-{bg,fg,border}` |
| Error row | notice row | `--tint-red-{bg,fg,border}` |
| Thread composer | `composer-card` classes from `CommandInput.tsx`, own placeholder, Send/Stop = shipped 44px buttons | `--bg-tertiary`, `--text-primary`, `--bg-primary` |
| Hand-off preview | inline panel (not portaled) | `--bg-secondary`, `--border-secondary` |

## States (drawn in the "Thread states" frame)

first ask → answering (Stop) → idle → stale → error → hand-off preview.

## Constraints from design.md D7

- The main composer is unchanged in every option, with no "aside" delivery mode.
- The side thread has its own composer and its own Stop, placed apart from the main Abort.
- The copy marker, staleness, errors and the hand-off preview are always visible in the thread surface.
