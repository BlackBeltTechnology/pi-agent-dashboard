# Spec Delta

## ADDED Requirements

### Requirement: Reduced motion and switched-off effects keep the state readable

While `fx-status-animation` is on and the system asks for reduced motion, a working, unread or waiting row SHALL keep a static tint in the colour of its state and run no animation. While the effect is off, a sidebar row SHALL show no tint; its status shape and sentence carry the state.

#### Scenario: Effect on, reduced motion

- **GIVEN** `fx-status-animation` is on and the system asks for reduced motion
- **WHEN** a streaming and an unread session render
- **THEN** their rows SHALL show a static amber and a static cyan tint, and no animation SHALL run

#### Scenario: Effect off

- **GIVEN** `fx-status-animation` is off
- **WHEN** a streaming and an unread session render
- **THEN** no tint SHALL render, and their working and "To review" shapes SHALL be visible

## MODIFIED Requirements

### Requirement: Session card surfaces the in-flight retry attempt

A session card SHALL display the current retry attempt number while a retry is
in flight for that session, so a retrying session is distinguishable from one
that errored and gave up.

The indicator SHALL be rendered as a branch of the card's sentence
about what is happening — the same place that otherwise names resuming, the question,
the running tool or thinking — and SHALL NOT introduce a separate
affordance competing with it on the same row.

Within that chain, the retry branch SHALL rank below the needs-you branch and
above the current-tool, streaming and idle branches. A session in a retry
backoff is not executing a tool, so the current-tool and thinking labels SHALL
NOT be shown in preference to it.

The retry set SHALL include a session whenever `retryState` is set, regardless
of whether `lastError` is also set. A provider retry normally carries both, so
gating on the absence of `lastError` would exclude the common case.

The attempt number SHALL be delivered to the card as a number, not inferred from
a boolean.

#### Scenario: Retrying with an error surfaced

- **GIVEN** a session whose state has both `retryState` (attempt 3) and `lastError` set
- **THEN** the session SHALL be a member of the retry set
- **AND** its card's activity indicator SHALL read "Retrying, attempt 3"

#### Scenario: Retrying with no error surfaced

- **GIVEN** a session whose state has `retryState` (attempt 2) and no `lastError`
- **THEN** its card's activity indicator SHALL read "Retrying, attempt 2"

#### Scenario: Retry outranks the streaming label

- **GIVEN** a session with `status: "streaming"` and `retryState` set at attempt 2
- **THEN** the activity indicator SHALL read "Retrying, attempt 2"
- **AND** SHALL NOT read the thinking label

#### Scenario: Retry outranks the current-tool label

- **GIVEN** a session with a `currentTool` set and `retryState` set at attempt 2
- **THEN** the activity indicator SHALL read "Retrying, attempt 2"
- **AND** SHALL NOT read the tool name

#### Scenario: Needs-you outranks retry

- **GIVEN** a session awaiting input via `ask_user` with no widget-bar prompt
- **AND** `retryState` set at attempt 2
- **THEN** the activity indicator SHALL read the needs-you label

#### Scenario: Errored, not retrying

- **GIVEN** a session with `lastError` set and `retryState` undefined
- **THEN** the activity indicator SHALL NOT show any retry label
- **AND** it SHALL fall through to its existing branch for that session state

#### Scenario: Ended sessions show no retry label

- **GIVEN** a session with `status: "ended"` and `retryState` still set
- **THEN** its sentence SHALL say why it ended and SHALL NOT mention a retry

#### Scenario: Retry label is additive — existing status channels are unchanged

- **GIVEN** a session with both `retryState` and `lastError` set
- **THEN** the card's status dot SHALL use the error color
- **AND** the status shape marker SHALL be the error shape
- **AND** the folder status capsule SHALL bucket the session as `error`

#### Scenario: Retry label meets the contrast floor

- **WHEN** the retry label is rendered in any supported theme in either light or dark mode
- **THEN** its foreground against the card surface SHALL clear a 4.5:1 contrast ratio
- **AND** its color SHALL come from a text token, never from a raw status or palette token

#### Scenario: Retry label survives reduced motion and greyscale

- **GIVEN** the user has `prefers-reduced-motion: reduce` set
- **THEN** the retry label and its attempt number SHALL remain legible
- **AND** no animation SHALL run on it
- **AND** the attempt number SHALL be conveyed by text, not by color alone

### Requirement: Streaming/resuming cards show a horizontal sweep gradient layered with a breathing tint

Session cards in `streaming` or `resuming` state (carrying the `card-working-pulse` state class, painted via the `card-stripes-running` overlay) SHALL display an animated **horizontal sweep gradient** instead of diagonal barber-pole stripes:

1. A **soft, double-wide color band** in low-alpha amber that glides **purely horizontally** (left→right) across the card, over a faint flat amber tint underlay.
2. The band SHALL read as a calm sweep (the same feel as the pending sent-prompt shimmer), NOT as hard high-contrast edges crossing the text.

The loop SHALL be **seamless and fluid**: the overlay carries a *repeating* horizontal gradient (one soft band per period `P`) and is translated by exactly one period via `transform: translateX(0 → P)` at constant (`linear`) velocity. Because the gradient is periodic, position `0` and position `P` are identical, so the loop has no visible exit/re-entry or velocity snap. The animation SHALL be compositor-only (`transform`, no `background-position` repaint).

The state class name SHALL remain `card-working-pulse` (applied on `status === "streaming"` or `resuming === true`) and the overlay class `card-stripes-running`, so existing component logic and tests continue to apply them unchanged.

**Precedence**: unchanged — `card-working-pulse` takes priority over `card-unread-pulse`.

When the `fx-status-animation` effect resolves off (see `card-visual-effects`), the same state class SHALL apply but the sidebar row SHALL paint no overlay.

#### Scenario: Streaming session card sweeps amber

- **WHEN** a `streaming` session card renders
- **THEN** the rendered card element has the `card-working-pulse` class
- **AND** the overlay computes a horizontal (90°) amber gradient band over a flat amber tint
- **AND** an animation translates the overlay along the X axis by exactly one gradient period at constant velocity (seamless loop)

#### Scenario: Resuming session card uses the same sweep

- **WHEN** a `resuming` session card renders
- **THEN** the card has the `card-working-pulse` class with the same horizontal sweep gradient

### Requirement: Unread sessions display the cyan sweep gradient

A session card whose backing `DashboardSession.unread === true` SHALL display the `card-unread-pulse` state class (overlay `card-stripes-unread`) **unless** a higher-priority class applies (`card-input-stripes` for `ask_user`, `card-working-pulse` for streaming/resuming).

`card-stripes-unread` SHALL render the **same horizontal sweep gradient geometry, period, and timing** as `card-stripes-running`, but with cool cyan colors:

- the swept band color SHALL be a low-alpha cyan (approximately `rgba(34, 211, 238, 0.20)`, Tailwind `cyan-400`)
- the flat tint underlay SHALL be a low-alpha cyan (approximately `rgba(34, 211, 238, 0.05)`)
- the same `translateX`-one-period seamless keyframe SHALL be reused.

Cyan keeps its distinct corner of the palette (distant from amber streaming, purple ask_user, green alive-dot, red error) and reads as "calm attention".

When the `fx-status-animation` effect resolves off (see `card-visual-effects`), the same state class SHALL apply but the sidebar row SHALL paint no overlay.

#### Scenario: Unread alive session sweeps cyan

- **GIVEN** a session with `status: "idle"`, `currentTool: undefined`, `unread: true`
- **WHEN** the card renders
- **THEN** the card element SHALL have the `card-unread-pulse` class
- **AND** SHALL NOT have `card-working-pulse` or `card-input-stripes`
- **AND** the overlay computes a horizontal cyan sweep gradient

#### Scenario: Streaming-and-unread session prefers amber over cyan

- **GIVEN** a session with `status: "streaming"`, `unread: true`
- **WHEN** the card renders
- **THEN** the card element SHALL have the `card-working-pulse` class
- **AND** SHALL NOT have the `card-unread-pulse` class

## REMOVED Requirements

### Requirement: Session card left gutter SHALL render a status-tinted capsule rail with an icon chip
**Reason**: Rows have no status rail; the shape at the start of the row carries the status.
**Migration**: See `sidebar-session-row`, "Status is a shape with a word".

### Requirement: ask_user state has dedicated rail and dot color
**Reason**: It pins the colour of the removed rail.
**Migration**: Precedence and colour are kept by `sidebar-session-row`, "Status is a shape with a word", and `folder-status-capsule`.

### Requirement: Session card activity indicator names a failed run
**Reason**: The row names the reason of a failure instead of the word alone. An ended session keeps saying why it ended.
**Migration**: See `sidebar-session-row`, "One sentence says what is happening".

### Requirement: Reduced-motion users get a static visual indicator
**Reason**: The two rules become one, because a switched-off effect no longer leaves a tint.
**Migration**: See "Reduced motion and switched-off effects keep the state readable".

### Requirement: Reduced-motion users get a static unread indicator
**Reason**: The two rules become one, because a switched-off effect no longer leaves a tint.
**Migration**: See "Reduced motion and switched-off effects keep the state readable".
