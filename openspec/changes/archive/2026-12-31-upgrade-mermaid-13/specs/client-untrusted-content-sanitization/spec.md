## MODIFIED Requirements

### Requirement: Mermaid SVG sanitization is final and fail-closed
The rendered SVG SHALL be sanitized with DOMPurify (SVG, SVG-filter and HTML profiles; form controls and embeds forbidden; no regular expressions) as the last step before caching or injection, for original and repaired renders. If DOMPurify fails or is unsupported, nothing SHALL be cached or injected. Directives SHALL NOT inject CSS. Colorizing SHALL work on an already-sanitized DOM. With Trusted Types, the SVG SHALL be injected through the sanitized-HTML policy.

#### Scenario: SVG xlink:href javascript dropped
- **WHEN** a rendered diagram contains an `<a xlink:href="javascript:alert(1)">`
- **THEN** the injected SVG SHALL NOT retain the `javascript:` reference

#### Scenario: event handler dropped in any quoting form
- **WHEN** the rendered SVG contains elements with event-handler attributes written double-quoted, single-quoted and unquoted
- **THEN** the injected SVG SHALL carry no event-handler attribute

#### Scenario: foreignObject labels preserved
- **WHEN** a flowchart label includes a `<br>` line break, or an SVG passed to the sanitizer carries an HTML label in `<foreignObject>`
- **THEN** the sanitized SVG SHALL still display the full label text on separate lines

#### Scenario: diagram types keep their features
- **WHEN** a flowchart with arrowheads, a sequence diagram, a class diagram and an ER diagram are rendered
- **THEN** each injected SVG SHALL keep its arrowheads or relation markers, theme colors and label text

#### Scenario: init directive cannot inject theme CSS
- **WHEN** a diagram starts with `%%{init: {"themeCSS": "@import url(//evil.example/x.css); * {display:none}", "fontFamily": "x;*{display:none}"}}%%`
- **THEN** the injected SVG SHALL contain neither the `@import` nor the injected rules, in any element or attribute

#### Scenario: repaired render sanitized
- **WHEN** a diagram's original source fails to render and the rule-repaired source renders an SVG containing an event-handler attribute
- **THEN** the injected SVG SHALL carry no event-handler attribute

#### Scenario: sanitizer failure fails closed
- **WHEN** the sanitizer throws or reports itself unsupported during a render
- **THEN** the block SHALL show either the error view or a repaired render that itself passed sanitization, and no unsanitized SVG SHALL be injected or stored in the outcome cache

#### Scenario: colorize survives Trusted Types enforcement
- **WHEN** a flowchart with default (un-authored) nodes renders while Trusted Types is enforced
- **THEN** its default nodes carry the theme accent tint exactly as without Trusted Types
