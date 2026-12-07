# Mock player: requests on opening the settings mock pages (task 5.4)

Measured 2026-12-07. Playwright Chromium 1440×900. Each of the 27 `2026-12-01-settings-*` mock pages was opened with no scroll and no click, then observed for 8 s.

- **Before**: the previous player (the installed `frontend-mockup-loop` site served by `serve_mock_site`).
- **After**: this branch's site (`npm run mocks`).
- **Scripted panes** are the specs listed in the section's `data-mk-panes` (Locate walks and script frames).

| | pane documents | scripted pane documents | all requests |
|---|---|---|---|
| Before | 133 | 54 | 254781 |
| After | 103 | 0 | 207318 |

The target was zero scripted pane documents on open, and it is met. The remaining pane documents are non-scripted isolated panes (phone and fixture panes), which still mount when scrolled near.

## Per page (after)

```
2026-12-01-settings-add-ons panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-addon-settings-patterns panes=2 scriptedPanes=0 requests=4780
2026-12-01-settings-agent-instructions panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-appearance panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-chat panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-default-model panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-developer panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-devices panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-folder-access panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-folder-scope panes=1 scriptedPanes=0 requests=3185
2026-12-01-settings-library panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-model-proxy panes=4 scriptedPanes=0 requests=7973
2026-12-01-settings-openspec panes=4 scriptedPanes=0 requests=7973
2026-12-01-settings-other-dashboards panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-pi panes=4 scriptedPanes=0 requests=7973
2026-12-01-settings-providers panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-remote-access panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-search panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-secrets panes=4 scriptedPanes=0 requests=7990
2026-12-01-settings-security-overview panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-security-prompts panes=2 scriptedPanes=0 requests=4780
2026-12-01-settings-server panes=4 scriptedPanes=0 requests=7972
2026-12-01-settings-services panes=4 scriptedPanes=0 requests=7990
2026-12-01-settings-session-cards panes=4 scriptedPanes=0 requests=7983
2026-12-01-settings-sessions panes=4 scriptedPanes=0 requests=7971
2026-12-01-settings-setup-flow panes=6 scriptedPanes=0 requests=11168
2026-12-01-settings-shell panes=4 scriptedPanes=0 requests=7972
```
