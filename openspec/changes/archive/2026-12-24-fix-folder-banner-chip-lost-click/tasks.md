# Tasks

- [x] 1.1 Add a test that clicks the chip from a `MutationObserver` as soon as it is inserted (`SessionList` integration, as in `CardSectionsContext.focus.test.tsx`); it fails with the chip still shown
- [x] 1.2 `FolderActionBanner.tsx`: derive "revealed" from the revealed state instead of resetting it in an effect; the test from 1.1 passes, and the existing cases (state change collapses, Focus drops a revealed banner) stay green
- [x] 1.3 Remove the `await act(async () => {})` and its comment from F7 in `CardSectionsContext.focus.test.tsx`
