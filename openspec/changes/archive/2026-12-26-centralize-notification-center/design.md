# Design

## Context

See proposal.md - Why. What the code gives us:

- Every toast that shows passes through `notificationStack.push` (`packages/client/src/lib/state/notification-stack.ts:77`), so one hook there records it. On desktop the app-level toasts never get that far (D10).
- `QuestionStack` (control) and the lazy `QuestionPanel` are mounted in `SessionList` row 1. The control returns `null` at zero (`components/questions/QuestionStack.tsx:251`), and an effect closes the panel when it empties (`:248`).
- `ResizableSidebar` does not render its children while collapsed (`components/shell/ResizableSidebar.tsx:50`), so the control does not exist then. An embedded dashboard has no sidebar on desktop (`App.tsx:3600`), and `EmbedHome` instead of the list on a phone (`App.tsx:3547`).
- `WorktreeInitStack` and the sudo chips are fixed overlays fed by module stores (`worktree-init-store`, `sudo-credential-bus`), so another component can read the same data. Both are mounted once per shell (`App.tsx:3526`, `:3530`, `:3599`, `:3641`).
- `Toast` owners are counters (`toast:0`) that restart after a reload (`components/primitives/Toast.tsx:39`). They cannot identify a record across reloads.

## Goals / Non-Goals

**Goals:** one list, no lost toast on either layout, no change for code that raises ordinary toasts.

**Non-Goals:** a generic notification framework or a registration API for sections. The five sections are fixed.

## Decisions

**D1. History is a separate store fed by the stack.** `lib/state/notification-history.ts` holds the records and the seen state. The stack calls it from `push`; the stack's own list, timers and docking do not change.

**D2. What is one record.** A push that replaces a stack entry in place updates the record of that entry id; when text or variant changed, the record gets the new time and is unseen again. Banners backed by live state are not recorded: they stay on screen until answered, and a reload shows them again. `StackEntryInput` gets `record: false` for them (`PackageRunBannerHost`, `FileAccessToastHost`; the recovery offer is neutral). That leaves one replayed kind: the server keeps plugin toasts and sends them again after a reload. `ToastSlot` passes `recordKey` = session, descriptor, level and text, and uses the same key for what it has pushed and what was dismissed, so a changed text shows and is recorded; the history remembers the last 200 keys beside the records and ignores a known one. Rejected: tracking when an event has ended. No producer sees every end (`ToastSlot` and `useFileAccessToasts` both miss some), and after a reload "not loaded yet" looks like "ended". Cost: a plugin that repeats the same id and text gets one record.

**D3. History is in `sessionStorage`, bound to one server and user (durable).** Context: the user wants missed toasts back, and toast text can hold paths and error output. Choice: `sessionStorage` under one versioned key that also stores the server and user it belongs to. It is read only once both are known and dropped when either differs; records made before that wait in memory. The user comes from a new App-level hook over `/auth/status` that yields the user id of the login plugin (`principal.sub`) or of the cookie sign-in (`user.email`, `packages/server/src/auth/auth-plugin.ts:605`), "anonymous" for every other successful answer, and nothing for a failed request (retried on reconnect). Anonymous covers no sign-in, a local browser, a paired device and a signed-out one alike; that is safe, because records of a named user are dropped for anonymous too, and the reverse. When the stored history is read, records already made in memory are merged: a plugin key that is already known drops the new one, and the unseen dot waits until then. `useSignedInUser` does not fit: it returns `null` for all of these and is mounted only in the sidebar (`SessionList.tsx:3499`). Sign out clears it at once (`components/identity/UserBar.tsx:74`), as does the server switch reset (`App.tsx:1153`). The binding is what makes this safe: a sign-in can expire, and another tab can change the server, without either of those paths running. Rejected: server storage, because it needs a protocol, per-user ownership and retention for messages that mostly concern one browser; `localStorage`, because it outlives the visit on a shared computer and mixes tabs. Consequence: a toast seen on one device is not in the history of another. A duplicated tab starts with a copy. Accepted limit: a request started on server A that fails after a switch may leave its toast in the history of B; only setup runs carry a generation (D7).

**D4. Neutral means not recorded.** The variant decides, so callers need no flag. The recovery offer is neutral and is not recorded; it stays on screen until it is answered, so it cannot be missed.

**D5. The control and panel keep their files and test ids.** `QuestionStack` and `QuestionPanel` grow instead of being renamed, so the diff stays small. New sections are own files in the lazy panel chunk: `InProgressSection.tsx`, `ActiveAccessSection.tsx`, `RecentSection.tsx`.

**D6. One control, three places.** `App` owns the inputs all places need (`send`, connection state, session names, open-session): the header row; the top of the collapsed rail, positioned over it so the "Sessions" tab stays centred; and beside `EmbedExit` in an embedded session (`App.tsx:2620`) or `EmbedHome`. `MobileShell` keeps both of its panels mounted, and an overlay keeps a frozen underlay, so the embedded places render the control only when they are the visible one. The panel takes its position from the control but is at least 320 px wide (today it copies the width of its anchor, `QuestionPanel.tsx`) and stays inside the window. Away from the header, opening a question selects the session directly. The reveal request (`App.tsx:758`) is never cleared today, and its effect runs again whenever `SessionList` mounts, which would pull the user back to an older session. `App` clears it once the list has handled it, and on every selection made without the list.

**D7. Setup failures toast on the change to failed.** One place in `lib/git/worktree-init-store.ts` sets a run to failed, for `markFailed` (`:215`) and `seed()` (`:177`), and pushes the toast only when this client listed the run as running. So the socket event and the request result make one toast, a failure during a lost connection is still announced by the reconnect snapshot, and an old failure at boot is not. `reconcile()` (`:153`) drops runs the server no longer reports as running before it calls `seed()`, so it notes the listed runs first. The store is also reset on a server switch, which it is not today; a request that settles after the reset is ignored, by a generation number taken when it started.

**D12. Approvals that did not go through move with the list (2026-12-26).** `worktree-init-confirm-over-ws` landed first and added a third way to a failed run: `markApprovalFailed` in `worktree-init-store.ts` sets `approval` (`refused` or `unconfirmed`) and no `code`. `WorktreeInitStack` shows it through `failedFace`: the title from `approvalFailureTitle` and `mdiShieldAlertOutline`. That moves to `InProgressSection.tsx` unchanged. It makes no toast: the caller skips it while a run is live, so no listed running run changed to failed (D7), and the folder banner already answers the click. Its own `epoch` already drops answers from an earlier server.

**D8. One bell with one number (user pick 2026-12-22).** Questions and reviews are added up; the colour says whether a question waits, the accessible name states both counts. Unseen records are a dot, running setup and cached access are glyphs beside the bell, or below it in the collapsed rail. Rejected: the split pill of today plus a bell. Measured in the mock with every mark: split 139 px and two lines at 411 px, one number 62 px and one line.

**D9. Focus mode.** The control takes `hideWaiting`: true only while the "Waiting on you" list is mounted. It hides counts, sections, names and the ring, but arrivals are still tracked, so switching never announces old questions. `calm-sidebar-and-session-header` is amended to match. Whichever change lands second wires the flag and merges the text of the `theme-system` requirement both modify.

**D10. App toasts reach the desktop (user pick 2026-12-23).** The app-level `<Toast>` and `SpawnErrorToastHost` are mounted only in the phone branch (`App.tsx:3525`, `:3527`). They move beside `NotificationStackHost` (`App.tsx:3436`), outside both shells, as do the recovery offer and `ToastSlot` (`App.tsx:2998`, today only in the session view). `SessionList` keeps its own `<Toast>`: those banners belong to the sidebar and leave with it, but stay in Recent. Desktop users will see toasts they did not see before; call sites that already show the same error in place are checked for doubles.

**D11. The header rule is relaxed (user pick 2026-12-23).** Measured with an available update: one line down to 306 px, against 280 px promised. With running setup and a cached password the worst case also wraps from 411 px up. Rejected: hiding the Discord link on narrow sidebars and showing setup and access only in the panel, which would hide a remembered password. Nothing is ever clipped.

## Seams under test

- `notificationStack.push` / `notificationHistory` snapshot: catches recording, dedupe, cap, storage and clearing; misses rendering.
- `QuestionStack` rendered with test stores: catches sections, marks, names and focus; misses real layout.
- `initStore` events: catches live against seeded failures; misses the server.
- `ToastSlot` rendered with session decorators (new, confirmed 2026-12-23): catches plugin replays and changed texts; misses the server.
- The signed-in user hook (new, confirmed 2026-12-23): catches whose history it is; misses real sign-in.
- The whole dashboard in Playwright (new for this change, confirmed 2026-12-23): catches mounts per layout, the rail, embed and phone; slow.
- Playwright `sidebar-header-fit.spec.ts`: catches clipping and wrapping, which jsdom cannot; slow.

## Risks / Trade-offs

- [The bell takes 28 px of row 1 at all times] → D11; task 3.4 checks the widths in a browser.
- [Desktop shows more toasts than before] → D10; doubles are removed, neutral ones stay short.
- [Clear all removes the focused button] → the panel container is focusable and takes the focus.
- [A cached password is less visible in a panel than as a chip] → the key glyph stays on the bell. On a phone inside a chat it is one step back.
- [Secrets in toast text reach storage] → text only, tab lifetime, bound to one user and server. Nothing new is shown: the same text was already on screen.
- [Entry chunk is close to its cap] → sections and history rendering are lazy, and the worktree card leaves the entry chunk.
- [Two open changes touch the header] → D9.

## Migration Plan

Client only. Deploy with a build and restart. Rollback is a revert; a left-over `sessionStorage` key is ignored and goes with the tab.
