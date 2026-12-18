# Spec Delta

## MODIFIED Requirements

### Requirement: SessionAssetsContext provides asset registry to MarkdownContent
The client SHALL expose a React context (`SessionAssetsContext`) carrying the current session's asset map. `ChatView` SHALL populate the context with the active session's assets. `MarkdownContent` instances rendered without a provider in scope SHALL receive an empty map (default value), in which case any `pi-asset:` references render as the unresolved placeholder.

#### Scenario: ChatView provides assets to descendant MarkdownContent
- **WHEN** ChatView renders the assistant message bubble for session "S" whose asset map contains hash "abc"
- **THEN** any descendant `MarkdownContent` SHALL be able to resolve `pi-asset:abc`

#### Scenario: MarkdownContent without provider has empty map
- **WHEN** `MarkdownContent` is rendered outside any `SessionAssetsContext.Provider` (e.g. in a markdown file preview opened outside a session)
- **THEN** the context value SHALL be an empty map and any `pi-asset:` reference SHALL render as the unresolved placeholder
