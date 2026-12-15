# Spec Delta

## Purpose

A fast local router that turns a plain-language desktop request into a named tape or single protocol step, and sends anything uncertain to a larger model instead of acting.

## ADDED Requirements

### Requirement: Request to step or tape
The router SHALL map a request to zero or more calls over a declared tool set (launch, close, focus, press, type, scroll, wait, screenshot, clipboard) or to a named tape. A request that no declared tool covers SHALL return no call.

#### Scenario: Out-of-scope request
- **WHEN** the request is "tell me a joke"
- **THEN** the router returns no call and the request is not acted on

### Requirement: Compound requests are split
The router SHALL split a request at "and", "then" and commas outside quotes, route each clause separately, and concatenate the calls in order.

#### Scenario: Two clauses
- **WHEN** the request is "type hello and press enter"
- **THEN** the router returns a type call with text `hello` followed by a press call with key `enter`

#### Scenario: Quoted text is not split
- **WHEN** the request is `type 'bread and butter'`
- **THEN** the router returns one type call with text `bread and butter`

### Requirement: Confidence gating
Each routed result SHALL carry a confidence. At or above the act threshold the call MAY run; between the confirm and act thresholds the router SHALL ask for confirmation; below the confirm threshold or with no call it SHALL escalate to the fallback model or refuse. Defaults SHALL be 0.7 to act and 0.5 to confirm, and both SHALL be configurable.

#### Scenario: Low-confidence call is not executed
- **WHEN** a routed call has confidence 0.3
- **THEN** it is not executed and the request goes to the fallback path

### Requirement: Executor normalisation
Before execution the router SHALL restore a leading `@` on element refs, fill a missing scroll amount with a default, and reject a call whose arguments are empty or contradict the request.

#### Scenario: Missing scroll amount
- **WHEN** the model returns a scroll call with amount 0
- **THEN** the executor runs it with the default amount

### Requirement: Router never selects elements
The router SHALL NOT choose a UI element. Element selection SHALL come from a tape selector or from the fallback model reading a snapshot.

#### Scenario: Click request without a tape
- **WHEN** the request is "click the Save button" and no tape covers it
- **THEN** the router escalates to the fallback model instead of inventing an element
