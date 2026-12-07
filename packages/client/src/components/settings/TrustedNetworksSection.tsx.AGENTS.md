# TrustedNetworksSection.tsx — index

Network trust section (Security & access › Devices): mode radio, trusted list, block-event banner, unreachable-bind advisory. Exports `addTrustedEntry`, `removeTrustedEntry`, `shouldShowLegacyHint`, `TrustedNetworksSection`. Moved out of `SettingsPanel.tsx`; `auth.bypassHosts` + `network` + `trustedNetworks` + `pairing` map to `devices`. See change: redesign-settings-ux-and-onboarding.
