# Spec Delta

## REMOVED Requirements

### Requirement: Autonomous mode toggle
**Reason**: pi-flows 0.12 removes AUTO mode (`flow:toggle-autonomous`, `flow:autonomous-mode-changed` and `flow_started.autonomousMode` are gone); the button no longer changes anything.
**Migration**: None in the dashboard. A fork's no-answer behaviour is now set in the flow itself (`ask_default`, decider, `on_error`, `ask: false`).
