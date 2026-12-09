# TrustedNetworksSection.tsx — index

Network trust helpers (Security & access › Devices): trusted-list ops, block-event banner, unreachable-bind advisory. Exports `addTrustedEntry`, `removeTrustedEntry`, `shouldShowLegacyHint`, `BlockEventTrustBanner`, `UnreachableTrustedNetworksAdvisory`. `TrustedNetworksSection` component deleted (dead; the Remote access page replaces). Moved out of `SettingsPanel.tsx`; `auth.bypassHosts` + `network` + `trustedNetworks` + `pairing` map to `devices`. See change: redesign-settings-ux-and-onboarding.
