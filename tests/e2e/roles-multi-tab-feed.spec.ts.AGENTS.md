# roles-multi-tab-feed.spec.ts — index

L3 #C23/#C24 (tasks 6.28/6.29): two tabs; A's REST Save acks B's equal staged edit + updates B's planning/Default model rows; a conflicting save keeps B's edit dirty, B's "Use this preset" gated. Stages via the `pi:roles-prefill` seam. B's planning model read from `roles-row-wrap-planning`. `afterEach` restores the live map by batch (a save mirrors into the active preset, so reloading it would not undo). See change: extract-roles-from-core.
