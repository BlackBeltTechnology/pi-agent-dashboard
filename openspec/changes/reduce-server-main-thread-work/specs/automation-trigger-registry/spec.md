## ADDED Requirements

### Requirement: Scheduler logging reports only changes

A repeated arming pass that finds the same automations in the same state SHALL NOT repeat its arming, skip, failure, or summary log lines. Suppressing a log line SHALL NOT suppress re-arming: each pass SHALL still arm every valid, enabled automation afresh.

#### Scenario: Unchanged pass is silent

- **GIVEN** an arming pass has logged the current automations
- **WHEN** another pass finds the same definitions and scopes
- **THEN** no arming, skip, failure, or summary line SHALL be logged

#### Scenario: A change is reported

- **WHEN** an automation is added, removed, edited, disabled, or enabled between two passes
- **THEN** the later pass SHALL log the change and the updated summary

#### Scenario: A broken automation warns once

- **GIVEN** an automation whose trigger configuration cannot be armed
- **WHEN** two passes find it unchanged
- **THEN** its warning SHALL be logged once

#### Scenario: A watch folder created later is still picked up

- **GIVEN** a `file` automation whose watch folder did not exist at the previous pass
- **WHEN** the folder exists at the next pass, with the definition unchanged
- **THEN** files arriving in the folder SHALL fire the automation
