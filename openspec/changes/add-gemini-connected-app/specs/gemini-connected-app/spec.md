# Spec Delta

## Purpose

An Android app that lets the operator reach one or more pi-dashboard servers by voice through Gemini: it lists and answers pending questions, sends prompts to existing sessions and reports session status, using each server's voice-scoped device bearer over existing REST roads.

## ADDED Requirements

### Requirement: Server profiles
The app SHALL keep a list of server profiles. Each profile has an alias, an `https` base URL, a device bearer and a default flag. When at least one profile exists, exactly one SHALL be the default. When the default profile is deleted, the alphabetically first remaining profile SHALL become the default.

#### Scenario: Add the first profile
- **WHEN** the operator saves alias `laptop`, base URL `https://macbook.tail1a2b3c.ts.net`, and a bearer that passes the connection test
- **THEN** the profile is listed and is the default

#### Scenario: Default reassigned on delete
- **WHEN** profiles `imac` and `laptop` exist, `laptop` is the default, and `laptop` is deleted
- **THEN** `imac` becomes the default

### Requirement: Profile validation
An alias SHALL be 1–20 ASCII letters, digits or hyphens, SHALL start with a letter, and SHALL be unique case-insensitively. A base URL SHALL be `https`, with a non-empty host and with no user info, query, fragment or path. A trailing `/` SHALL be removed. Invalid input SHALL be refused with the reason, and the profile SHALL NOT be saved.

#### Scenario: Plain http refused
- **WHEN** the operator enters base URL `http://192.168.16.10:8000`
- **THEN** the field shows that `https` is required, and Save stays disabled

#### Scenario: Numeric or non-ASCII alias refused
- **WHEN** the operator enters alias `2` or `iroda-gép`
- **THEN** the alias is refused

#### Scenario: Case-insensitive duplicate refused
- **WHEN** a profile `Laptop` exists and the operator saves another profile with alias `laptop`
- **THEN** the save is refused

#### Scenario: Trailing slash normalised
- **WHEN** the operator saves `https://macbook.tail1a2b3c.ts.net/`
- **THEN** the stored base URL has no trailing slash

### Requirement: Setup string paste
Text inserted into the token field SHALL first be trimmed. Trimmed text of the form `pi-voice:<baseUrl>#<token>` SHALL fill the base URL and the token. Trimmed text that starts with `pi-voice:` but has no `#` or an empty token SHALL be refused as a malformed setup string. Any other trimmed text SHALL be taken as the token.

#### Scenario: Setup string with a trailing newline
- **WHEN** the operator pastes `pi-voice:https://macbook.tail1a2b3c.ts.net#pdt_abc` followed by a newline
- **THEN** the base URL and token fields are filled as for the string without the newline

#### Scenario: Setup string fills both fields
- **WHEN** the operator pastes `pi-voice:https://macbook.tail1a2b3c.ts.net#pdt_abc` into the token field
- **THEN** the base URL field holds `https://macbook.tail1a2b3c.ts.net`, and the token field holds `pdt_abc`

### Requirement: Changing the address needs a new token
While the base URL of a saved profile differs from its stored URL, the app SHALL NOT use the stored bearer. Test and Save SHALL stay disabled until a new token is entered. Saving SHALL replace the stored bearer. Cancelling SHALL leave the profile unchanged.

#### Scenario: Edit URL without a new token
- **WHEN** the operator changes the base URL of a saved profile and leaves the token field empty
- **THEN** Test and Save stay disabled, with a message that a new token is required, and no request is sent

#### Scenario: Cancel keeps the profile
- **WHEN** the operator changes the base URL and then cancels
- **THEN** the stored URL and bearer are unchanged

### Requirement: Connection test proves a voice-scoped token
The connection test SHALL require `200` from `GET /api/sessions`. It SHALL then probe `GET /api/paired-devices` and require `403` whose JSON `error` is `purpose_not_allowed`. Only then SHALL it pass. A `200` probe body SHALL be discarded unread. The test's failure messages, given in the scenarios, take precedence over "Error reporting". A profile SHALL NOT be saved without a passing test.

#### Scenario: Voice token accepted
- **WHEN** the bearer is a voice-purpose token
- **THEN** sessions answers `200`, the probe answers `403 purpose_not_allowed`, and the test passes

#### Scenario: Ordinary control token refused
- **WHEN** the probe answers `403 insufficient_scope`
- **THEN** the test fails with "not a voice token: create a Voice assistant token"

#### Scenario: Probe served
- **WHEN** the probe answers `200` (an operate token, or a trusted network admitting an unrecognised token)
- **THEN** the test fails with "not a voice-scoped token: create a Voice assistant token"

#### Scenario: Not a dashboard
- **WHEN** `GET /api/sessions` answers `404`
- **THEN** the test fails with "this address is not a pi-dashboard server"

#### Scenario: Revoked token without sign-in configured
- **WHEN** `GET /api/sessions` answers `403 network_not_allowed`
- **THEN** the test fails with "token not recognised, or this network is not allowed"

### Requirement: Error reporting
Every function SHALL map a server failure to a spoken reason that names the server alias:
- `401` (including `bearer_expired`): "token rejected".
- `401 sign_in_required`: "sign-in required, voice not supported there".
- `403 network_not_allowed`: "token not recognised or network not allowed".
- `403 insufficient_scope` or `purpose_not_allowed`: "not allowed".
- Any other `4xx`: "refused", plus its code.
- `5xx`: "server error".
- Timeout or connection failure: "unreachable".

#### Scenario: Sign-in required
- **WHEN** a road answers `401` with error `sign_in_required`
- **THEN** the result says the server requires sign-in and voice access is not supported there

#### Scenario: Not allowed
- **WHEN** a road answers `403 purpose_not_allowed`
- **THEN** the result says the token is not allowed to do that

#### Scenario: Timeout
- **WHEN** a server does not answer within the request deadline
- **THEN** the result names that server as unreachable

### Requirement: Bearer custody
The app SHALL store each bearer under authenticated encryption, with a key held by the platform keystore and a fresh random nonce for every write. The key SHALL be usable only while the device is unlocked, and a profile SHALL NOT be saved unless the device has a secure lock screen. Stored bearers SHALL be excluded from cloud backup and device-to-device transfer. A bearer SHALL never appear in logs, in function results, or in the UI after saving.

#### Scenario: Bearer masked after save
- **WHEN** the operator reopens a saved profile
- **THEN** the token field shows a placeholder, and the plaintext is not displayed

#### Scenario: Key invalidated
- **WHEN** the stored bearer can no longer be decrypted (for example, the screen lock was removed)
- **THEN** the profile is marked "token unavailable, paste a new one", and functions report that server as needing setup

#### Scenario: No lock screen
- **WHEN** the device has no secure lock screen and the operator saves a profile
- **THEN** the save is refused with a message to set a screen lock

#### Scenario: Locked phone
- **WHEN** a function is called while the device is locked
- **THEN** no request is sent, and the result asks the user to unlock the phone

### Requirement: Clipboard hygiene
The token field SHALL offer a Paste action. The action SHALL read the clipboard, apply "Setup string paste", and clear the clipboard at once. A paste made through the keyboard instead is not cleared, and the field's hint SHALL say to use the Paste action.

#### Scenario: Cleared on Paste action
- **WHEN** the operator taps Paste and the clipboard holds a setup string
- **THEN** both fields are filled, and the clipboard is cleared before any test or save

### Requirement: Gemini-callable functions
The app SHALL expose exactly four functions to the system assistant, each with a natural-language description: list pending questions, answer a question, send a prompt, and get session status. The functions SHALL call only the five voice roads.

#### Scenario: Functions are registered
- **WHEN** the app is installed on an Android 16+ device
- **THEN** the platform lists exactly the four functions for the app's package

### Requirement: Server selection
List, prompt and status SHALL accept an optional server alias, matched case-insensitively. When it is omitted, list and status SHALL query every profile, and prompt SHALL use the default profile. An unknown alias SHALL return the known aliases and send no request. When no profile exists, every function SHALL say that the app must be set up first.

#### Scenario: Unknown alias
- **WHEN** Gemini calls send prompt with server `office`, and no profile has that alias
- **THEN** nothing is sent, and the result names the known aliases

#### Scenario: No profiles
- **WHEN** any function is called and no profile exists
- **THEN** no request is sent, and the result says to open the app and add a server

### Requirement: Spoken session label
Wherever a result names a session, the app SHALL use the session's `name` from `GET /api/sessions`. If the session has no name, it SHALL use the cwd basename. If the session is unknown, it SHALL say "an unnamed session". A session id SHALL never be used as a label.

#### Scenario: Unnamed session
- **WHEN** a question's session has no name and its cwd is `/Users/robson/Project/bosch`
- **THEN** the item names the session `bosch`

### Requirement: List pending questions
The list function SHALL fetch `GET /api/questions` and `GET /api/sessions` from each queried profile. It SHALL merge the rows and sort them oldest first, by `askedAt` and then by id. It SHALL speak at most the first 5, numbered 1–5, followed by the count of the rest. Each spoken item SHALL carry its number, server alias, session label, question text, options, and whether it can be answered by voice.

#### Scenario: Two servers with questions
- **WHEN** the laptop has one open question and the iMac has two
- **THEN** the result lists three items numbered 1–3, oldest first, each with its server alias

#### Scenario: More than five
- **WHEN** there are 8 open questions in total
- **THEN** the result speaks items 1–5 and says "and 3 more"

#### Scenario: No questions
- **WHEN** no queried server has an open question
- **THEN** the result states that there are no open questions

#### Scenario: One server unreachable
- **WHEN** one queried server fails and another answers
- **THEN** the result lists the reachable server's questions and names the failed server with its reason

### Requirement: Question detail for speech
For the spoken items only, the list function SHALL fetch `GET /api/questions/:id`, with the requests running in parallel. It SHALL include the question text and the options, numbered. It SHALL include the brief when `briefStatus` is `provided` or `ready`. It SHALL NOT request brief generation. When a detail fetch fails, the item SHALL use the row's preview and be marked not answerable by voice.

#### Scenario: Options read back
- **WHEN** a spoken `select` question has options `yes`, `no` and `later`
- **THEN** the item includes the three options

#### Scenario: Detail unavailable
- **WHEN** the detail fetch for a spoken item fails
- **THEN** the item uses the preview and is marked not answerable by voice

### Requirement: Agent-authored text is made speakable
Question text, options, briefs and session names come from agents or users. Before they are included in a result, the app SHALL strip markdown, replace each URL with the word "link", and truncate each field to 300 characters. Options SHALL be spoken in this form but submitted in their original text.

#### Scenario: URL in a question
- **WHEN** a question reads "Deploy to https://staging.example.com now?"
- **THEN** the spoken text is "Deploy to link now?"

### Requirement: Listing snapshot
The app SHALL keep the most recent listing's spoken items as a mapping from item number to:
- server alias,
- question id,
- type,
- options, each in its original and spoken form,
- `allowOther`,
- answerability,
- session label.

The snapshot SHALL be valid while it is younger than 10 minutes. It SHALL hold nothing else, and each listing SHALL replace it.

#### Scenario: Snapshot expires
- **WHEN** Gemini calls answer 11 minutes after the last listing
- **THEN** nothing is submitted, and the result asks to list the questions again

#### Scenario: Unspoken item not answerable
- **WHEN** 8 questions exist and Gemini answers item 7
- **THEN** nothing is submitted, and the result gives the valid range 1–5

### Requirement: Answer a question
The answer function SHALL resolve the item number through the snapshot to one question. It SHALL validate the answer per "Answer normalisation", and SHALL submit a valid answer to `POST /api/questions/:id/answer` as `{answer}`.

#### Scenario: Unknown item number
- **WHEN** the item number is not in the snapshot
- **THEN** nothing is submitted, and the result gives the valid range

### Requirement: Answer normalisation
The answer SHALL be normalised by question type:
- **`select`:** an option's number, or a case-insensitive match of exactly one option's spoken or original form, sends that option's original text. A match on several options is refused. When `allowOther` is set and nothing matches, the trimmed answer is sent as-is.
- **`confirm`:** yes/igen is sent as `"true"`, and no/nem as `"false"`.
- **`input`:** the trimmed non-empty answer is sent.

#### Scenario: Answer a select question
- **WHEN** Gemini answers item 1 with `Yes`, and its options include `yes`
- **THEN** the app submits `yes`

#### Scenario: Hungarian confirm
- **WHEN** Gemini answers a `confirm` item with `igen`
- **THEN** the app submits `"true"`

#### Scenario: Invalid confirm answer
- **WHEN** Gemini answers a `confirm` item with `maybe`
- **THEN** nothing is submitted, and the result asks for yes or no

#### Scenario: Spoken form of a formatted option
- **WHEN** an option's original text is `**Deploy** staging` and Gemini answers `deploy staging`
- **THEN** the app submits `**Deploy** staging`

#### Scenario: Ambiguous spoken option
- **WHEN** two options both speak as "Deploy to link" and Gemini answers `deploy to link`
- **THEN** nothing is submitted, and the result lists the options with their numbers

#### Scenario: Option by number
- **WHEN** Gemini answers a `select` item with `2`
- **THEN** the app submits the second option's original text

#### Scenario: Answer not among options
- **WHEN** the answer matches no option and `allowOther` is not set
- **THEN** nothing is submitted, and the result lists the valid options

### Requirement: Answer outcome reporting
The answer function SHALL report the server outcome truthfully, naming the session by its snapshot label:

| Server reply | Result |
|---|---|
| `200` with `transmitted: true` | delivered |
| `200` with `transmitted: false` | not delivered, the session is not connected, the question is still open |
| `409` | already answered |
| `404` | the question no longer exists |
| `400` | refused, with the server's error text |
| anything else | per "Error reporting" |

#### Scenario: Delivered
- **WHEN** the server answers `200` with `transmitted: true`
- **THEN** the result says the answer was delivered to the named session

#### Scenario: Session not connected
- **WHEN** the server answers `200` with `transmitted: false`
- **THEN** the result says the answer was not delivered and the question is still open

#### Scenario: Already answered elsewhere
- **WHEN** the server answers `409`
- **THEN** the result says the question was already answered

### Requirement: Voice-unsupported question types
The app SHALL submit answers only for the types named in "Answer normalisation" (`select`, `confirm` and `input`) whose snapshot entry is answerable. For any other type (including `multiselect`, `batch`, `editor` and custom types), or an entry marked not answerable, it SHALL submit nothing and SHALL say that the question must be answered in the dashboard.

#### Scenario: Batch question
- **WHEN** Gemini tries to answer a `batch` item
- **THEN** nothing is submitted, and the result says to answer it in the dashboard

#### Scenario: Not answerable now
- **WHEN** the snapshot entry is marked not answerable
- **THEN** nothing is submitted, and the result says it cannot be answered by voice right now

### Requirement: Session name matching
The app SHALL resolve a spoken session name against the sessions on the target server that are not `ended` and not `hidden`. Name and session are compared after normalisation: case, diacritics, whitespace and the separators `-_./:` are removed. Each session is matched on its `name` and on its cwd basename. Tiers are tried in order: exact, prefix, contains. The first tier with a match decides; one matching session is a match. A name that normalises to empty SHALL be refused.

#### Scenario: Unique exact match beats prefix
- **WHEN** live sessions are named `bosch` and `bosch-staging`, and the spoken name is `bosch`
- **THEN** `bosch` is matched

#### Scenario: Ambiguous prefix
- **WHEN** live sessions are named `bosch-api` and `bosch-ui`, and the spoken name is `bosch`
- **THEN** the result is ambiguous and lists both

#### Scenario: Diacritics ignored
- **WHEN** a live session is named `Zenit-Böngésző`, and the spoken name is `zenit bongeszo`
- **THEN** it is matched

#### Scenario: Empty name refused
- **WHEN** the spoken name is `---` or blank
- **THEN** nothing is matched, and the result asks for a session name

### Requirement: Send a prompt to an existing session
The prompt function SHALL resolve the session on the target server. It SHALL submit `POST /api/session/:id/prompt` with the trimmed text and no `delivery` field, so the server's follow-up default applies. It SHALL refuse blank text and text whose first non-space character is `/` or `!`. It SHALL NOT create, resume, abort or shut down sessions.

#### Scenario: Unique match
- **WHEN** Gemini sends "run the tests" to session `bosch`, and exactly one live session matches
- **THEN** the prompt is submitted to that session, and the result names it

#### Scenario: Ambiguous or no match
- **WHEN** zero sessions, or more than one, match
- **THEN** nothing is sent, and the result lists the candidates (or the live session names)

#### Scenario: Command prefix refused
- **WHEN** the text is `/compact` or `!ls`
- **THEN** nothing is sent, and the result says commands cannot be sent by voice

#### Scenario: Session has no bridge
- **WHEN** the server answers `502`
- **THEN** the result says the session is not reachable and the prompt was not delivered

#### Scenario: Prompt refused by the session
- **WHEN** the server answers `409` or `404`
- **THEN** the result says the prompt was not accepted and gives the reason

### Requirement: Session status
The status function SHALL report, for each queried server, the open-question count and the sessions that are not `ended` and not `hidden`. Each session is reported with its spoken label and state (`streaming` → working, `active`/`idle` → idle). When a session name is given, it SHALL report every session that matches at the deciding tier on each queried server, with the server alias. A server whose sessions or questions fetch fails SHALL be named with its reason.

#### Scenario: Status of all sessions
- **WHEN** Gemini asks for status without naming a session
- **THEN** the result lists, per server, the live sessions with working or idle state and the open-question count

#### Scenario: Same name on two servers
- **WHEN** a session named `bosch` matches on both laptop and iMac, and no server is given
- **THEN** both are reported, each with its server alias

#### Scenario: No match
- **WHEN** no live session matches the given name on any queried server
- **THEN** the result says no live session has that name

### Requirement: Speech-shaped results
Every function result SHALL be plain text. Text the app composes SHALL contain no markdown, URLs, session ids, question ids or tokens, and agent-authored text SHALL pass through "Agent-authored text is made speakable". A list SHALL name at most 5 items and then the count of the rest. Results SHALL be in Hungarian when the device locale is Hungarian, and in English otherwise.

#### Scenario: Long session list
- **WHEN** a server has 9 live sessions
- **THEN** the status result names 5 and says "and 4 more"

#### Scenario: No secrets in results
- **WHEN** any function returns a result
- **THEN** the text contains no bearer, session id or question id

### Requirement: Bounded network behaviour
Each server request SHALL complete or fail within 8 seconds in total, and SHALL NOT be retried automatically. Requests to different servers SHALL run in parallel. One function call SHALL finish within 12 seconds, reporting any server still pending at that point as unreachable. HTTP redirects SHALL NOT be followed, and the bearer SHALL be sent only to the profile's base URL origin.

#### Scenario: Redirect not followed
- **WHEN** a server answers `302` to another host
- **THEN** the app does not follow it and reports the server as unreachable

#### Scenario: Slow server
- **WHEN** one server does not answer for 8 seconds
- **THEN** that request is abandoned, and the result reports that server as unreachable
