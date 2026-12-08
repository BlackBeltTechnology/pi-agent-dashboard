# context-breakdown-view Specification

## Purpose
TBD - created by archiving change add-context-breakdown-view. Update Purpose after archive.

## Requirements

### Requirement: Ring popover SHALL show the context breakdown by category

When a session has a breakdown, the context ring popover (accessible name `Context usage`) SHALL show, below the usage line, a stacked bar and six rows — System prompt, Tools, Project context, Skills catalogue, Messages, Free — each with its token figure and share. Tools, Project context and Skills catalogue rows SHALL show their item counts from the breakdown's `counts`.

#### Scenario: Category rows
- **GIVEN** a 1,000,000-token window, 127,000 tokens used, and a breakdown with system prompt 9,100, tools 31,400 over 45 tools, project context 4,300 over 3 files and skills 12,700 over 130 skills (tokens)
- **WHEN** the user opens the ring popover
- **THEN** rows read System prompt ≈9.1k, Tools ≈31.4k (45 tools), Project context ≈4.3k (3 files), Skills catalogue ≈12.7k (130 skills), Messages ≈69.5k and Free ≈873.0k

### Requirement: Breakdown figures SHALL be marked as estimates and never rely on colour alone

The four baseline rows and every item row SHALL show `ceil(chars / 4)` tokens; Messages and Free SHALL be derived as defined below. Every figure SHALL use the ring's token formatter and be prefixed with `≈`, except an exact `0`. Each category SHALL carry a text label next to its colour swatch.

#### Scenario: Estimate marks
- **GIVEN** a popover showing a breakdown
- **WHEN** it renders
- **THEN** every non-zero token figure starts with `≈` and every swatch has a visible label

### Requirement: Messages and Free SHALL follow live context usage

With `baselineTokens` the sum of the four baseline rows and `used = max(contextUsage.tokens, baselineTokens)`, Messages SHALL be `used − baselineTokens`, Free SHALL be `max(0, contextWindow − used)`, and shares and the stacked bar SHALL use `max(contextWindow, used)` as denominator, so the six rows never exceed 100%. They SHALL be recomputed whenever context usage changes, without waiting for a new breakdown.

#### Scenario: Messages follow live usage
- **GIVEN** the popover is open with Messages ≈69.5k
- **WHEN** context usage rises to 140,000 tokens without a new breakdown
- **THEN** Messages reads ≈82.5k

#### Scenario: Over the window
- **GIVEN** usage of 1,020,000 tokens in a 1,000,000-token window
- **WHEN** the popover opens
- **THEN** Free reads 0 and the stacked bar fills its full width

#### Scenario: Estimate above real usage
- **GIVEN** a 100,000-token window, real usage 50,000 tokens and a baseline estimate of 57,500 tokens
- **WHEN** the popover opens
- **THEN** Messages reads 0, Free reads ≈42.5k and the shares sum to 100%

### Requirement: Popover SHALL explain a missing breakdown

When the session has no breakdown, the popover SHALL show the usage line, the text `Breakdown appears after the next model request.` and a disabled `Details` action.

#### Scenario: No breakdown yet
- **GIVEN** a session with context usage and no breakdown
- **WHEN** the popover opens
- **THEN** it reads `Breakdown appears after the next model request.` and `Details` is disabled

### Requirement: Open views SHALL update with a newer breakdown

When a newer breakdown for the session arrives while the popover, drawer or sheet is open, it SHALL re-render with the new figures without closing.

#### Scenario: Live update in the drawer
- **GIVEN** the drawer is open showing 45 tools
- **WHEN** a breakdown with 46 tools arrives for the session
- **THEN** the drawer shows 46 tools and stays open

### Requirement: Client SHALL drop stale breakdowns

The client SHALL discard a session's breakdown when the session state is reset, and SHALL close an open breakdown drawer or sheet when the user switches to another session.

#### Scenario: Session reset
- **GIVEN** a session with a breakdown in client state
- **WHEN** a `session_state_reset` for that session arrives
- **THEN** the popover shows `Breakdown appears after the next model request.`

#### Scenario: Session switch closes the drawer
- **GIVEN** the breakdown drawer is open for session A
- **WHEN** the user opens session B
- **THEN** the drawer is closed

### Requirement: Details SHALL open a non-modal drawer on desktop

On desktop the popover `Details` action SHALL close the popover and open a non-modal drawer on the right of the chat pane, labelled `Context breakdown`, leaving the chat visible and showing when the breakdown was measured.

#### Scenario: Chat stays visible
- **GIVEN** the popover shows a breakdown measured at 12:41
- **WHEN** the user activates `Details`
- **THEN** a drawer labelled `Context breakdown` opens beside the still-visible chat and reads `Estimated from the last measured request (12:41).`

### Requirement: Details panel SHALL list items per category

The breakdown drawer and the mobile sheet SHALL hold four tables, each sorted by tokens descending with a share-of-section column: Tools (name, source, tokens), Context files (path, tokens), Skills (name, tokens) and System prompt blocks (label, tokens). A folded `(+N more)` entry and the `other` block SHALL always be listed last. Each table SHALL show its first 10 rows and, only when it has more than 10 rows, a `Show all (N)` control, where N is the number of rows received, revealing the rest.

#### Scenario: Tools sorted by cost
- **GIVEN** a breakdown whose most expensive tool is `Agent` at ≈3.2k
- **WHEN** the details drawer opens
- **THEN** the first Tools row is `Agent` with its source and ≈3.2k

#### Scenario: Show all
- **GIVEN** 130 skills
- **WHEN** the user activates `Show all (130)` in the Skills table
- **THEN** all 130 skill rows render

#### Scenario: No Show all for short tables
- **GIVEN** a Context files table with 3 rows
- **WHEN** the details drawer opens
- **THEN** no `Show all` control renders for it

#### Scenario: Folded entry stays last
- **GIVEN** a skills list of 299 entries plus `(+151 more)` carrying more tokens than any single skill
- **WHEN** the user shows all skills
- **THEN** `(+151 more)` is the last row before `Overhead`

### Requirement: Details tables SHALL account for overhead

The Tools, Context files and Skills tables SHALL end with an `Overhead` row whose figure is `ceil((category chars − sum of item chars) / 4)`, which is never negative. Every row figure is rounded on its own, so a table may differ from its popover row by display rounding.

#### Scenario: Overhead row from characters
- **GIVEN** a tools category of 125,600 characters whose items sum to 123,600 characters
- **WHEN** the details drawer opens
- **THEN** the Tools table ends with `Overhead ≈500`

### Requirement: Details panel SHALL be keyboard operable and readable

The desktop drawer SHALL move focus to its close button when it opens, be keyboard operable without trapping focus, and close on the close button or on Escape while focus is inside it, returning focus to the context ring. The mobile sheet SHALL behave as a modal dialog with a Back button that closes it and returns focus to the ring button. Long context-file paths SHALL be truncated in the middle with the received path as a tooltip.

#### Scenario: Long path is truncated
- **GIVEN** a context file `~/Project/pi-agent-dashboard/packages/client/src/components/session/AGENTS.md`
- **WHEN** the Context files table renders in the 420 px drawer
- **THEN** the row starts with `~/Project/`, ends with `AGENTS.md`, and its tooltip shows the full received path

#### Scenario: Escape in the composer leaves the drawer open
- **GIVEN** the details drawer is open and focus is in the chat composer
- **WHEN** the user presses Escape
- **THEN** the drawer stays open

#### Scenario: Escape closes the panel
- **GIVEN** the details drawer is open
- **WHEN** the user presses Escape
- **THEN** the drawer closes and focus returns to the context ring
