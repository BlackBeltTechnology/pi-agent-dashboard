# Spec Delta

## ADDED Requirements

### Requirement: An action contribution MAY supply its card summary

An `automation.action.<source>` contribution SHALL be able to declare an optional sync `summarize(payload): string`. The automation plugin SHALL compute each action summary on the server from it, and the board SHALL render that summary. Without `summarize`, on a throw, or on a non-string result, the summary SHALL be the action kind. A fan-out keeps `N actions`. Automation SHALL NOT branch on another plugin's action kind.

#### Scenario: Flows supplies the flow summary
- **GIVEN** the flows plugin publishes `flows.run` with `summarize` returning `flow <name>`
- **WHEN** the board lists an automation whose action is `flows.run` with payload `{ flow: "nightly" }`
- **THEN** the card SHALL show `flow nightly`

#### Scenario: Flows absent falls back to the kind
- **GIVEN** the flows plugin is not loaded
- **WHEN** the board lists the same automation
- **THEN** the card SHALL show `flows.run`

#### Scenario: Throwing summarize falls back
- **WHEN** a contribution's `summarize` throws
- **THEN** the card SHALL show the action kind and one warning SHALL name the source

#### Scenario: Automation names no flows action
- **WHEN** `packages/automation-plugin/src` production sources are searched for `"flows.run"`
- **THEN** no match SHALL be found
