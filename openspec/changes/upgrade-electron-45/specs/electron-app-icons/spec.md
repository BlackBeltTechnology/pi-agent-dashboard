## MODIFIED Requirements

### Requirement: PWA icons updated
The PWA icons SHALL use the same centered π design as the Electron app icon. They are committed files with their own full-bleed crop, without the app icon's transparent margin, so the icon generation script SHALL NOT write them.

#### Scenario: PWA icons match app icon
- **WHEN** `public/icon-512.png` and `public/icon-192.png` are compared with the master icon
- **THEN** both SHALL show the same recentered design, filling the canvas without a transparent margin

#### Scenario: Icon script leaves the PWA icons alone
- **WHEN** the icon generation script runs
- **THEN** `public/icon-512.png` and `public/icon-192.png` SHALL be unchanged
