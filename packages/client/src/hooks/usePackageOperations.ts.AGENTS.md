

## rework-addons-browse-tab

Mirror hook. Adds `cancel(source, action?)` and `drainNotice`; `coreUpdate` takes one name or several (one POST). `move` / `resetToNpm` go through `packageQueue.trackPost` (rows show Queued); `moveTracker` keeps partial-success bookkeeping. `operation` also carries `action` + `label`. Re-renders from `packageQueue.version`. See change: rework-addons-browse-tab.
