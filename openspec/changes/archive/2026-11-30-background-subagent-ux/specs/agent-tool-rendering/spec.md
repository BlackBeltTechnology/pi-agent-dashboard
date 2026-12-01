## REMOVED Requirements

### Requirement: Subagent detail opens in a dialog from the card
**Reason**: The card's 70vh `ui:dialog` duplicated the full-screen subagent page the Processes lane already opens. Every Open now reaches that page.
**Migration**: The card's Open navigates to `/session/:sessionId/subagent/:agentId`, specified by the ADDED requirement below and by `subagent-popout-view`.

## ADDED Requirements

### Requirement: Subagent detail opens the full-screen page from the card

The `AgentToolRenderer` detail affordance (Open) SHALL navigate in the same tab to the subagent detail page `/session/:sessionId/subagent/:agentId` for the card's `sessionId` and `agentId`, the same page a Processes-lane row opens. The card SHALL NOT open a dialog and SHALL NOT open a new browser tab or window for detail. A background started card SHALL render no detail affordance; its run is opened from the dock row.

#### Scenario: Open navigates to the page

- **WHEN** the user activates the subagent card's Open
- **THEN** the shell SHALL navigate to `/session/<sessionId>/subagent/<agentId>`
- **AND** no dialog, browser tab or window SHALL open

#### Scenario: Back returns to the chat

- **GIVEN** the user opened the subagent page from the card
- **WHEN** the user activates the page's back control or the browser Back
- **THEN** the session chat SHALL show again

#### Scenario: Detail affordance disabled without an agent id

- **WHEN** the subagent card has no resolved `agentId` yet (or no resolved session state to render the timeline)
- **THEN** Open SHALL be disabled and SHALL NOT navigate
- **AND** both `agentId` and the session state SHALL be resolved before Open is enabled

#### Scenario: Background started card has no detail affordance

- **WHEN** the card is a background started card (`toolDetails.background: true` with a non-empty string `toolDetails.id`)
- **THEN** it SHALL render no Open control
- **AND** the background run SHALL be openable from its Processes-lane row
