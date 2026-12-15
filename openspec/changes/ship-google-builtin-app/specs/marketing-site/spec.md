## ADDED Requirements

### Requirement: Published policy pages carry no placeholders
The deploy build of the marketing site SHALL fail while `site/privacy.html` or `site/terms.html` contains a `[[...]]` placeholder. A local build SHALL only warn.

#### Scenario: Placeholder left in the privacy policy
- **WHEN** the deploy workflow builds the site and `site/privacy.html` still contains `[[YYYY-MM-DD]]`
- **THEN** the build fails naming the page, and nothing is deployed

#### Scenario: Local build with a draft policy
- **WHEN** a developer runs the local site build with a placeholder in `site/terms.html`
- **THEN** the build succeeds with a warning naming the page
