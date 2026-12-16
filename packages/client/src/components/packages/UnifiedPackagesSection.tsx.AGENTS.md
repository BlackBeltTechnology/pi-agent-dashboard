

## rework-addons-browse-tab

`moveLocked` removed (Move / Reset queue). Core "Update All" (Core group and Updates tab) calls `operations.coreUpdate(names[])` once = one POST. `busy` derives from `statusFor(...) === "running"`. Browse tab renders `AddonsDiscoverTab`. See change: rework-addons-browse-tab.
