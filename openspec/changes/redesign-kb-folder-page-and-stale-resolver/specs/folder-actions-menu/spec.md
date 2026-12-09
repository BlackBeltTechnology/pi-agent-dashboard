## ADDED Requirements

### Requirement: Menu items may point at their plugin's folder page

A `folder-actions-menu` contribution MAY declare `homePage: true`. The host SHALL bind it to the contributing plugin's own `folder-settings-page` claim (the plugin id comes from the plugin context, never from the item), and SHALL ignore it when that plugin has no such claim. The field SHALL NOT change how the item renders in the menu.

#### Scenario: KB item names its page
- **WHEN** the KB sidebar section registers its `kb-reindex` item
- **THEN** the item carries `homePage: true` and the host resolves it to the kb plugin's Knowledge base page

#### Scenario: No folder page
- **WHEN** a plugin without a `folder-settings-page` claim registers an item with `homePage: true`
- **THEN** the item is treated as if `homePage` were absent
