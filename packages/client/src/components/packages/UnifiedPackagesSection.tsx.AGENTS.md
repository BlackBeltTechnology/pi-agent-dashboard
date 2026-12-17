

## rework-addons-browse-tab

`moveLocked` removed (Move / Reset queue). Core "Update All" (Core group and Updates tab) calls `operations.coreUpdate(names[])` once = one POST. `busy` derives from `statusFor(...) === "running"`. Browse tab renders `AddonsDiscoverTab`. See change: rework-addons-browse-tab.

Tab bar `flex-nowrap overflow-x-auto`, tabs `whitespace-nowrap shrink-0`; listens to `ADDONS_SET_TAB_EVENT` (strip Show) → `setTab`. See change: addons-queue-strip-and-result-banners.
