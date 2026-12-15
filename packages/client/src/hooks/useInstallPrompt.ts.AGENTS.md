# useInstallPrompt.ts — index

PWA install-prompt state. Returns `{ canInstall, isInstalled, isIOS, prompt }`. Defers `beforeinstallprompt` event; `isInstalled`/`isIOS` detected via `display-mode: standalone` + UA. `prompt()` triggers deferred install.

- add-client-environment-detection: installed = `detectShell().shell === "pwa"` (any installed display mode or iOS `navigator.standalone`); `isIOS` = iOS UA and not installed.
