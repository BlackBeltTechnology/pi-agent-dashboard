# Spec Delta

## Purpose

A fast local router that turns a plain-language desktop request into a named tape or single protocol step, runs routed steps only through the guarded executor, and sends anything uncertain to a fallback instead of acting.

## ADDED Requirements

### Requirement: Request to step or tape
The router SHALL map a request to zero or more calls over its declared tool set: launch, close, key press, type, scroll, wait, screenshot, clipboard set, clipboard get, app listing, and run a tape by a name from the configured tape registry. It SHALL have no click tool.

#### Scenario: Out-of-scope request
- **WHEN** the request is "tell me a joke"
- **THEN** the router reports "not a desktop request", nothing is acted on, and the fallback is not called

### Requirement: Element and out-of-scope requests
A request that asks to act on a UI element (click, tap, select, toggle, check, uncheck, choose) SHALL go to the host's fallback without any call running. Any other request for which no clause produces a call SHALL be reported as not a desktop request and SHALL NOT be sent to the fallback.

#### Scenario: Element request
- **WHEN** the request is "click the Save button"
- **THEN** no call runs and the fallback receives the request

#### Scenario: Named tape
- **WHEN** the request is "run the invoice tape" and the registry has a tape named `invoice`
- **THEN** the router returns a run-tape call for `invoice`

### Requirement: Routed steps use the guarded executor
Every routed step SHALL execute through the same guarded executor as a tape step. The router SHALL NOT call a backend directly.

#### Scenario: Routed launch of a non-allowlisted app
- **WHEN** the request is "open Terminal" and Terminal is not allowlisted
- **THEN** the call is refused by the executor and the refusal is logged

### Requirement: Compound requests are split
The router SHALL split a request at "and", "then", "and then", ", then" and commas outside quotes, only where the text after the separator begins with a verb of its tool set; when the clause before it is a `type` or `clipboard set` clause, only a verb of a non-text tool (press, launch, open, close, quit, scroll, wait, screenshot) SHALL split it, route each clause separately, and keep the calls in order.

#### Scenario: Two clauses
- **WHEN** the request is "type hello and press enter"
- **THEN** the router returns a type call with text `hello` followed by a press call with key `enter`

#### Scenario: Quoted text is not split
- **WHEN** the request is `type 'bread and butter'`
- **THEN** the router returns one type call with text `bread and butter`

#### Scenario: Text containing a tool verb
- **WHEN** the request is "type read and write notes"
- **THEN** the router returns one type call with text `read and write notes`

#### Scenario: Separator not followed by a verb
- **WHEN** the request is "type Search and Replace"
- **THEN** the router returns one type call with text `Search and Replace`

### Requirement: Confidence gating
Each clause SHALL carry the model's confidence. Defaults SHALL be 0.7 to act and 0.5 to confirm, configurable in the package configuration. If every clause is at or above the act threshold, the calls MAY run. If the request has at least one call and any clause is below the confirm threshold, has no call, or had a call rejected by normalisation, none SHALL run and the whole request SHALL go to the host's fallback callback, or be refused without one.

#### Scenario: Low-confidence call is not executed
- **WHEN** a routed call has confidence 0.3
- **THEN** it is not executed and the fallback callback receives the request

### Requirement: Confirm band
When no clause is below the confirm threshold but at least one is below the act threshold, the whole call list SHALL go to the host's confirm callback once and run only on approval; no callback means deny. A compound request SHALL never run partially.

#### Scenario: Confirm band without a callback
- **WHEN** a routed call has confidence 0.6 and no confirm callback is configured
- **THEN** the call is not executed

#### Scenario: Mixed compound
- **WHEN** a two-clause request has confidences 0.9 and 0.6 and the user approves the confirm callback
- **THEN** both calls run in order

### Requirement: Routed call normalisation
Before handing calls to the executor the router SHALL fill a missing scroll amount with a default, map key names to the backend's names (`enter` to `return`), and reject a call whose text or app argument does not occur in the request after case and whitespace normalisation.

#### Scenario: Missing scroll amount
- **WHEN** the model returns a scroll call with amount 0
- **THEN** the call is passed on with the default amount

#### Scenario: Argument not in the request
- **WHEN** the model returns `type` with text that does not appear in the request
- **THEN** the call is rejected

### Requirement: Router never selects elements
The router SHALL NOT choose or pass on a UI element. Element selection SHALL come from a tape selector or from the fallback reading a snapshot.

#### Scenario: No element passed on
- **WHEN** the model returns any call carrying an element ref
- **THEN** the call is rejected and the request goes to the fallback

### Requirement: Router sidecar failure
The router SHALL send one request at a time to its model process. When the process is missing, fails to start, or times out, the router SHALL stop it, report itself unavailable for that request, route the request to the fallback without acting, and start a fresh process for the next request; it SHALL NOT crash the host.

#### Scenario: Timeout does not desynchronise
- **WHEN** a request times out and its late answer arrives after the next request is sent
- **THEN** the late answer is discarded with the stopped process and the next request gets its own answer

#### Scenario: Model package missing
- **WHEN** the Needle package is not installed
- **THEN** the router reports unavailable and the request goes to the fallback
