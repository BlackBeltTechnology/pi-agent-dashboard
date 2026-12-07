# ClaudeCompatControls.tsx — index

Claude subscription compat UI over `claudeCompatStore`: `ClaudeCompatSignInPrompt` (inline Turn on / Not now, stays open after a failed save), `ClaudeCompatRowControl` (anthropic-row `role="switch"` + state, "needs the Flows plugin" note via `usePluginAvailability().isUnavailable("flows")`), `ClaudeCompatUninstallNotice` (switch on + `isAnthropicMessagesSource` exact normalized match; dismissal in `localStorage` per browser). Exports `SECONDARY_BUTTON_CLASS`, `compatSaveFailedText`. testids `claude-compat-*`. See change: retire-anthropic-messages-bridge.
