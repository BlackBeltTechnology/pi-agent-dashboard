## MODIFIED Requirements

### Requirement: Overlay route registration
The subagent detail page SHALL register a `shell-overlay-route` slot claim that matches the parent-session-scoped path `/session/:sessionId/subagent/:agentId` and identifies `sessionId` as the session parameter.

#### Scenario: Route pattern matches and dispatches
- **WHEN** the shell location matches `/session/:sessionId/subagent/:agentId`
- **THEN** the overlay-route slot renders the subagent detail claim as fullscreen content
- **AND** the claim receives the extracted `params` (`sessionId`, `agentId`), the parent `session` resolved from the `sessionId` param, and an `onBack` callback

#### Scenario: Non-matching location
- **WHEN** the shell location does not match the claimed path
- **THEN** the overlay-route slot renders no subagent detail content

### Requirement: Page chrome and title
The subagent detail page SHALL present a chrome header for a found subagent and SHALL set the browser tab title from the subagent identity while mounted.

#### Scenario: Header for a found subagent
- **WHEN** the subscription is resolved, the parent session exists, and the subagent identified by `agentId` is present in the parent session's subagents map
- **THEN** the page renders a header showing the parent-session label (falling back to `sessionId`) and the subagent's display name (falling back to its type)
- **AND** the header shows a back affordance that invokes `onBack` when the callback is provided
- **AND** the subagent detail is rendered in page mode

#### Scenario: Document title lifecycle
- **WHEN** the subagent detail page is mounted
- **THEN** the browser tab title is set to the subagent display name (or type or `agentId`) followed by the parent label (or `sessionId`) and `pi`
- **AND** the title is reset to `pi` when the page unmounts

## ADDED Requirements

### Requirement: Every Open reaches the full-screen subagent page

Open on a background subagent row (dock, AgentControl result, chat entries) and Open on the foreground Agent card SHALL navigate to `/session/:sessionId/subagent/:agentId` in the same tab. No subagent Open SHALL show a dialog or a new browser window. Browser Back and the page's back control SHALL return to the chat.

#### Scenario: Chat card Open
- **WHEN** the user activates Open on a foreground Agent card
- **THEN** the shell SHALL navigate to `/session/<sid>/subagent/<agentId>`
- **AND** no dialog SHALL open

#### Scenario: Back returns to chat
- **GIVEN** the user opened the subagent page from the chat
- **WHEN** the user goes back
- **THEN** the session chat SHALL show again
