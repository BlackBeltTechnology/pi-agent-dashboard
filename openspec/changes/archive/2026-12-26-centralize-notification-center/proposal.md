# Proposal

## Why

Notifications appear in four places: toasts at the top right, the questions and reviews control in the sidebar header, the worktree setup card at the bottom right and the "Forget sudo password" chip at the bottom left. A toast that was missed is gone. The user wants one place for all of them.

## What Changes

- **One notification center.** The control in the sidebar header becomes the center. It is always visible, as a plain bell when nothing waits; today it disappears at zero. One number replaces the two counts: questions plus reviews, coloured when a question waits.
- Mockup: mockups/2026-12-22-notification-center (in this change).
- **Five sections.** Needs you, To review (both unchanged), In progress, Active access, Recent. A section without entries does not show.
- **Recent.** Toasts still pop up at the top right. Each one is also kept in Recent with its time, except neutral ones such as "Copied" and banners that stay until answered, such as "waiting for file access". Recent keeps the newest 50 for the life of the browser tab, also across a reload, and can be cleared. It is never shown to another user or for another server. Entries are text only: an old "Retry" could act on something that has changed.
- **Unseen marker.** The bell shows a dot for toasts recorded since the center was last open, in the error colour when one of them is an error.
- **Desktop shows app toasts.** Today messages such as "Committed" or a server switch error, and failed starts in folders that are not on screen, only show in the phone layout. They will show on desktop too.
- **Worktree setup moves in.** The bottom-right card goes. Setup runs are listed under In progress, and a failed run also pops up as a toast.
- **Cached sudo password moves in.** The bottom-left chip goes. Sessions with a cached password are listed under Active access with a Forget button, and the bell shows a key while there is one.
- **Reachable without the sidebar.** While the sidebar is collapsed the bell sits on top of its rail. In an embedded dashboard it sits beside "Open full dashboard".
- **Header row.** It may take a second line on sidebars narrower than 306 px when an update is available, and while setup runs or a sudo password is remembered. Nothing is cut off.
- **Focus mode.** The planned "Waiting on you" list (`calm-sidebar-and-session-header`) keeps questions and reviews. The bell stays in Focus mode and holds the other three sections. The artifacts of that change are amended to say so.

Not in this change: history saved on the server or shared across devices, actions on past toasts, and changes to push notifications or operating system notifications.

## Capabilities

### New Capabilities

- `notification-center`: the one place that lists what needs the user, what is running, what access is active and what was announced recently.

### Modified Capabilities

- `pending-question-stack`: the control stays at zero entries, and the panel holds more than two sections and stays open when they are empty.
- `notification-stack`: every producer of app banners feeds the stack in both layouts.
- `sidebar-header`: row 1 always carries the notification control, and the one-line rule is relaxed for it.
- `theme-system`: the token-only rule names the new sections instead of the removed worktree card.
- `worktree-init-feedback`: setup runs are grouped in the notification center instead of in a corner card, and a live failure is announced.

## Discipline Skills

- `security-hardening`: the control that forgets a cached sudo password moves, and toast text is written to browser storage.
- `doubt-driven-review`: before the plan is implemented.
- `review-code`: before commit.

## Impact

- Code: `packages/client/src/components/questions/` (control and panel), `lib/state/notification-stack.ts` and a new history store beside it, `components/worktree/WorktreeInitStack.tsx` (removed), `components/SudoCredentialDialog.tsx` (chip removed), `components/shell/ResizableSidebar.tsx`, `components/session/SessionList.tsx`, `App.tsx`, i18n catalogs (`en`, `hu`, `zh-CN`).
- No protocol, REST, server or stored-data change. The history lives in `sessionStorage`. Rollback is a revert.
- Tests that expect no control at zero, the corner card or the chip are updated.
- Entry chunk: the panel is already loaded on demand, and the new sections go there.
- `add-persistent-onboarding-card` plans around an overlap with the worktree card; that overlap no longer exists.
- Docs: packages/docs-site/src/content/docs/chat/questions-approvals.mdx
- Docs: packages/docs-site/src/content/docs/git/worktrees.mdx
- Docs: screens
- Docs: catalog
