# safe-navigation.tsx — index

SDK navigation chokepoints over shared `classifyUrl`: `SafeLink` (blocked → inert `<span>`, external → `noopener noreferrer`), `openExternalUrl(url,{target,keepOpener})` (internal → `noopener` unless `keepOpener`), `assignLocation`, `useSafeNavigation(hooks)` → `{openUrl, navigateTo}`, single `role=status` link-blocked notice. Allowlisted raw-sink module. See change: harden-client-sinks.
