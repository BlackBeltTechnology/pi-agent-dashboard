

## rework-addons-browse-tab

Unchanged. Move / reset now ride the server queue; the row Queued state comes from `packageQueue.trackPost`. The tracker still registers `moveId` after the 202 and owns partial-success. A cancelled composite (`cancelled: true`, `moveId` set) lands as an error state. See change: rework-addons-browse-tab.
