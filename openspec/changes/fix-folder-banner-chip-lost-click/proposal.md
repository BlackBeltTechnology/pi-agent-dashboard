# Proposal

## Why

A click on a folder's compact warning chip can be lost. `FolderActionBanner.tsx` collapses the banner with an effect (`setRevealed(false)` when `rung` or `suppressChip` changes). The chip appears in the DOM before that effect runs. A click in between sets `revealed` to true, then the effect sets it back to false: the banner does not open and the user has to click again.

Found while diagnosing the flaky test F7 in `CardSectionsContext.focus.test.tsx` (change `fix-recurring-flaky-tests`, task 3.4), which failed this way in CI on 2026-12-11, 12-14 and 12-16. A test that clicks as soon as the chip is inserted fails 3 of 3 runs, with the chip still shown 1.5 s later. For a user the window is a few milliseconds, longer on a busy page.

## What Changes

- `FolderActionBanner`: a change of state still collapses the banner, but no longer through an effect that can undo a later click. For example, store which state the user revealed and compare it while rendering.
- A regression test that clicks the chip the moment it is inserted.
- F7 drops the `act` call that waits for the effect.

No change to what the chip and banner show, and none to Focus mode.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

None. The chip is already documented to reveal the banner; this fixes a case where it does not (`skip_specs: true`).

## Discipline Skills

- `systematic-debugging`: the regression test must fail before the fix.
- `review-code`: before commit.

## Impact

- `packages/client/src/components/folder/FolderActionBanner.tsx` and its tests. Client only; rollback is a revert.
