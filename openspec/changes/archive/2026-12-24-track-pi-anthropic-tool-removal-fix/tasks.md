# Tasks — track-pi-anthropic-tool-removal-fix

> 2026-12-23: root cause corrected, see "Correction" in `proposal.md`. Section 1
> waited for an upstream fix that is not needed; it no longer gates section 3.
> The section 2 repro passed on pi 1.10.0 (`claude-opus-5-5`, `claude-opus-5-6`),
> run with the normal agent dir instead of an isolated one.
>
> Archived 2026-12-24 at the user's request with 3.2 and 3.4 (check in a normal
> session) not recorded as done. Correction posted on pi#11376:
> https://github.com/earendil-works/pi/issues/11376#issuecomment-8012603080

## 1. Check whether the fix shipped (superseded)

- [ ] 1.1 Issue state:
  `gh issue view 11376 -R earendil-works/pi --json state,stateReason,closedAt`
- [ ] 1.2 Installed vs latest pi:
  `pi --version; npm view @earendil-works/pi-coding-agent version`
- [ ] 1.3 Changelog mention (installed copy):
  `grep -n -i "tool_removal\|tool_reference\|top-level tool" "$(npm root -g)/@earendil-works/pi-coding-agent/node_modules/@earendil-works/pi-ai/CHANGELOG.md"`
- [ ] 1.4 Code check: in `pi-ai/dist/api/anthropic-messages.js` `convertMessages`,
  `tool_removal` is no longer emitted for tools that are only in the top-level
  `params.tools` list.

Continue to section 2 only when 1.1–1.3 point to a fix.

## 2. Verify without the workaround

- [ ] 2.1 Repro dir `/tmp/pi-repro` (recreate if `/tmp` was cleared): `ext.ts`
  registers tool `foo` and removes it at the first `turn_end` via
  `pi.setActiveTools(...)`; `agent/` holds only `auth.json` + `settings.json`
  (no overrides). Full script is in issue #11376.
- [ ] 2.2 Run:
  `cd /tmp/pi-repro && PI_CODING_AGENT_DIR=/tmp/pi-repro/agent pi -ne -e ./ext.ts --model anthropic/claude-opus-5-5 --session-dir /tmp/pi-repro/sessions -p "Run 'echo one', then 'echo two', then 'echo three', then reply DONE."`
- [x] 2.3 Pass = reply ends with `DONE`, no `tool_reference_unresolved`.

## 3. Remove the workaround

- [x] 3.1 Back up `~/.pi/agent/models.json`, then delete
  `providers.anthropic.modelOverrides.<id>.compat.supportsMidConvoToolChanges`
  for the 7 models listed in `proposal.md`; drop empty objects.
- [ ] 3.2 Open `/model` (reloads `models.json`) and run one normal session turn.
- [x] 3.3 Delete the failure memory about this bug, or mark it fixed with the pi version.
- [ ] 3.4 In a normal session, reload a dashboard plugin so tools drop, then run a
  turn with at least one tool call; no `tool_reference_unresolved`.
- [x] 3.5 Archive this change.

## Rollback

If any session hits `tool_reference_unresolved` again, re-add the
`supportsMidConvoToolChanges: false` flags from
`~/.pi/agent/models.json.bak-toolchanges-20261223234413`.
