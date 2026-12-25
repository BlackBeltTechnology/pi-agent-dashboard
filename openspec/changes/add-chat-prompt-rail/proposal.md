# Proposal

## Why

Long chats are hard to move around in. Today the chat offers only "scroll to top" and "scroll to bottom", so finding an earlier prompt means scrolling through replies and tool output. The token bars can jump to a turn, but they show no text and can be hidden.

T3 Code and Codex desktop both solve this with a thin rail that has one mark per user prompt. `ChatView` can already jump to rows that are not mounted, so most of the machinery exists.

## What Changes

- Add a **prompt rail** to the left of the desktop chat, in its own 28px gutter, so it never covers text at rest.
- One mark per user prompt. Neighbours share a mark when space runs out; every prompt stays reachable.
- Hovering or focusing shows a preview: the prompt, up to 3 lines of the last finished reply in that turn, and "Prompt 4 of 12".
- Clicking places that prompt at the top of the chat and stops auto-follow. Today's turn jump uses the same path, so it now also lands on the prompt itself instead of the previous turn's change table.
- Previous / next buttons step one prompt at a time. Arrow keys, Home, End, Enter and Escape work on the rail.
- The current prompt and the prompts on screen are highlighted while scrolling.
- Where messages are not loaded, the rail shows a break at that place. Clicking it goes to the chat's existing "Load earlier" control. With default settings the missing part is in the middle of the chat.
- The rail is hidden on phones, in narrow chat panes, with fewer than 2 prompts, and in embedded chats that do not ask for it.

Mockup: mockups/2026-12-25-chat-prompt-rail (in this change). Accepted: option A, left gutter. The hover-only (B) and right-side (C) placements were not chosen.

### Non-goals

- Marks for prompts the browser has not loaded. This needs a server-side prompt index and a protocol change.
- Loading history from the rail while reading elsewhere. The existing loader holds the reading position only when its control is on screen.
- Making message ids unique after older history is loaded. This is an existing defect; the rail does not depend on the ids.
- Bookmarks, prompt search, generated titles, new global shortcuts, or a phone version.

## Capabilities

### New Capabilities
- `chat-prompt-rail`: moving through a chat by its user prompts - marks, preview, jump, stepping, position and access to older history.

### Modified Capabilities

- `token-stats-bar`: Click-to-scroll lands on the prompt bubble and no longer relies on a fixed 200ms guard.

## Impact

- Client only: `packages/client/src/components/chat/ChatView.tsx`, a new `PromptRail.tsx`, a new pure helper `packages/client/src/lib/chat/prompt-rail.ts`, one prop in `App.tsx`, and i18n strings.
- No server, protocol, storage or dependency change. No migration. Rollback is removing the prop in `App.tsx`.
- Desktop chat text loses 28px of width when the rail is shown.
- Docs: packages/docs-site/src/content/docs/chat/live-chat.mdx
- Docs: no screens to re-record. Every recorded docs session has one prompt, so none shows the rail.
- Docs: catalog

## Discipline Skills

- `performance-optimization`: the rail tracks scrolling and streaming in very long chats.
- `review-code`: non-trivial change next to the chat scroll logic, before commit.
