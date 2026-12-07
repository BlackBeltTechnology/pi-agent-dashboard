# mobile-depth.ts — index

Computes `MobileShell` nav depth from route-match flags. Exports `MobileDepthInput`, `getMobileDepth(input)` — depth 2 for overlay/pi-resource routes, 1 for session/folder/settings/folder-settings/tunnel, 0 otherwise. URL-driven after overlay-url-routing; plugin overlays excluded. See change: overlay-url-routing.

`MobileDepthInput.overlayDepth?: 1|2` — App passes matched claim depth ONLY for `presentation:"content"`; with `hasOverlayRoute` it overrides depth 2. See change: add-plugin-app-host.

`MobileDepthInput.hasSetupRoute?` (`/setup`) → depth 1 (phone start page with setup shows as detail panel). See change: redesign-settings-ux-and-onboarding.
