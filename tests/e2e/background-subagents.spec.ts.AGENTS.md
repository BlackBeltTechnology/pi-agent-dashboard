# background-subagents.spec.ts — index

L3 background subagents (dock + chat) vs real producer. F6-F9/X1/X3 from show-background-subagents-in-dock; #F13 deferred end under force-shed + ghost-row specs from fix-background-subagent-ghost-rows. Adds #F6 (asking row `background-asking-pinned` stays at lane top after scrolling 7 rows; `[[faux:subagent-background-many-asking]]`) and #X12 (first end frame dropped by `page.routeWebSocket`; row leaves ≤45 s without reload via 30 s quiet reconcile). See change: background-subagent-ux.
