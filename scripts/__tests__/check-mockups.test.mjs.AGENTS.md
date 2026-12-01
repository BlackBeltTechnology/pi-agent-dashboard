# __tests__/check-mockups.test.mjs — index

`check-mockups.mjs` entries/findings (#E15: dated live passes, static dir needs `STATIC.md`, loose `.html` reported, adopted STATIC.md board via `moveMockDir` passes) + repo wiring: adapter loads workspace skill, root routing line (#E18), mockup-loop version unchanged vs develop (#E19). See change: add-mock-site-exact-env.

add-mock-locate-frame: `LIVE` fixture source declares `locate`; #E5 temp-git diff table (added / modified source w/o locate → `NO LOCATE`, decision-only, untouched, `_locate` helper → nothing, `_board/index.html` → not a live mock), #E6 static shapes (`locateFinding`), #E7 `NO PHONE LOCATE`, #X6 no `--base` → usage exit 2. See change: add-mock-locate-frame.
