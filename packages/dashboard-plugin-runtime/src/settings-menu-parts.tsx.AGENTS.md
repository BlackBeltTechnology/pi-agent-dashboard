# settings-menu-parts.tsx — index

Kit parts with keyboard/pointer behaviour. `SettingsHelpTip({label,children,align?})` ("?" tip: hover/focus/tap, Esc closes, name "About <label>"). `SettingsOverflowMenu({label,items,testId?})` + `SettingsOverflowMenuItem` (⋮ `role=menu`: Enter/Space/ArrowDown open on first enabled item, arrows/Home/End skip disabled, Enter runs + focus back to trigger, Esc closes, outside/Tab closes). See change: redesign-kb-folder-page-and-stale-resolver.
