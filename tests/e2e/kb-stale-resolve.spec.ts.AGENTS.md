# kb-stale-resolve.spec.ts — index

L3 (NOT run until the docker harness is up). Resolve confirm from the KB page Stale rows item; `/api/kb/stale-summary`, `/resolve-stale`, `/stats` `resolver` stubbed. #E16 parallel limit 0/1/4/7/8/12 → 8/1/4/7/8/8 + raise link, #E17 facts + Cancel focus + no POST on Cancel/Escape, #E18 per-run cap 50 + "N more - run again", #E19 disabled reasons (pending/504/no fast/withDiff 0/subagents false·null/offline), #X11 Retry re-GETs, #X12 409 Already running, #F1 stay put then toast with Open, #F2 client-side navigation keeps the toast, #F3 `page.clock` 30 s → toast without action. See change: redesign-kb-folder-page-and-stale-resolver.

Run notes: #E19 offline = host websocket status (`useShellConnectionStatus`); the spec closes the routed shell sockets and refuses reconnects, `setOffline` alone never drops an established socket.
