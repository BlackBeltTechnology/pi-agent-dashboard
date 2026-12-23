# Spec Delta

## ADDED Requirements

### Requirement: Device notice seam in the server plugin API
The server plugin context SHALL offer an optional function that sends a device notice with a title, body, dashboard path and optional tag. It SHALL return nothing and SHALL NOT throw for delivery problems. A host without the function SHALL leave it undefined.

#### Scenario: Plugin on a host without the seam
- **WHEN** a plugin checks for the function on an older host
- **THEN** it SHALL find it undefined and be able to continue without device alerts

#### Scenario: Invalid notice
- **WHEN** a plugin passes a notice with an empty title
- **THEN** nothing SHALL be delivered, the problem SHALL be logged and the plugin SHALL keep running

### Requirement: Activation seam in the server plugin API
The server plugin context SHALL offer an optional function to subscribe to the plugin being disabled or enabled again at runtime, whichever route changed it. The host SHALL call subscribers with the new state, and a failing subscriber SHALL NOT affect others or the change itself.

#### Scenario: Disabled at runtime
- **WHEN** a loaded plugin is disabled, directly or through a dependency
- **THEN** its subscriber SHALL be called with the disabled state without a server restart

#### Scenario: Subscriber fails
- **WHEN** one plugin's subscriber throws
- **THEN** the plugin SHALL still be disabled and other subscribers SHALL be called

### Requirement: Operator predicate in the server plugin API
The server plugin context SHALL offer an optional read-only predicate for whether a plugin route request comes from an operator. It SHALL be true for a locally trusted caller, and for a paired device or signed-in session whose tier is `operate` or which has no tier because the dashboard assigns none. Under enforced identity only the local operator SHALL count. A trusted network SHALL NOT change the answer.

#### Scenario: Low tier on a trusted network
- **WHEN** a signed-in session with the `observe` tier calls a plugin route from a trusted network
- **THEN** the predicate SHALL be false

#### Scenario: No credentials on a trusted network
- **WHEN** a caller without credentials calls from a trusted network
- **THEN** the predicate SHALL be false

#### Scenario: Another user under enforced identity
- **WHEN** identity is enforced and a user who is not the local operator calls
- **THEN** the predicate SHALL be false

### Requirement: Host API version covers the new seams
The host API version SHALL be raised by one minor version when the device notice, activation, operator predicate, popup and notification center section seams are added, and a plugin that requires it SHALL be able to declare that minimum.

#### Scenario: Existing plugins stay compatible
- **WHEN** a plugin declares a caret range on the previous minor version
- **THEN** it SHALL load unchanged
