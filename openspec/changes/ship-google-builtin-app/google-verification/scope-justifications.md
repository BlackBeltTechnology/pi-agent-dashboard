# Scope justifications — as submitted

Supersedes the archived kit (`openspec/changes/archive/2026-11-24-add-google-connect/google-verification/scope-justifications.md`), which assumed other project names and justified `drive.readonly` / `drive`. The built-in app requests neither.

Paste per scope into Google Auth Platform → Data access (and the Verification centre form). Keep wording consistent with the demo video and https://pi-dashboard.dev/privacy.html.

| Project | Client | Scopes |
|---|---|---|
| `pi-dashboard-dev-app` (#741132674179) | Desktop (`BUILT_IN.local`), loopback redirect + PKCE | §1 + §2 + §3 (19) |
| `pi-dashboard-dev-remote` (#704961524743) | Web (`BUILT_IN.remote`), redirect `https://pi-dashboard.dev/oauth/return.html` | §1 + §2 (15) — no restricted scopes |

## App description ("What does your app do?")

pi-dashboard is open-source, self-hosted software (desktop app, npm package, Docker image) for monitoring and controlling AI coding-agent sessions. Optionally, a user connects one or more Google accounts in the dashboard's Settings → Google accounts and turns on individual products (Gmail, Calendar, Drive, Docs, Sheets, Slides, Tasks, Contacts) at a permission level chosen per account. The user's AI agent can then work with those products on request. Before the first sign-in the dashboard shows an in-app disclosure of what is accessed, where it is stored and that content goes only to the user's configured AI model provider. Every write action is confirmed by the user in a dialog. Sign-in runs between the user's browser, Google and the user's own dashboard; tokens and data stay on the user's machine. The developer (BlackBelt Technology Zrt.) operates no server that receives Google user data.

## Data use ("How will the app use the data?")

When the user asks the agent to work with a connected product (e.g. "summarise unread mail from my accountant", "what's on my calendar tomorrow", "read this spreadsheet"), the dashboard calls the corresponding Google API on the user's behalf and passes the relevant content to the AI model provider the user configured, solely to produce the response the user requested. Tokens are stored only in the dashboard's local credential store. Data is not sold, not used for advertising, not transferred to data brokers and not used to train generalised AI/ML models. Use of information received from Google APIs adheres to the Google API Services User Data Policy, including the Limited Use requirements.

## §1 Non-sensitive

### `openid`, `.../auth/userinfo.email`
Identify the connected Google account (stable subject id) and show its verified email, so the user can connect several accounts and the agent can address each by email.

### `.../auth/drive.file`
Drive level "Files the agent creates": the agent can upload files from the user's workspace to Drive (after confirmation) and later read, export or update only those files. Least-privilege Drive access; the app never requests `drive.readonly` or `drive`.

## §2 Sensitive

Every product is off until the user turns it on per account; read and write are separate levels; every write is confirmed in a dialog that previews the change.

### `.../auth/calendar.readonly` / `.../auth/calendar.events`
Read: "what's on my calendar tomorrow", free/busy before proposing meeting times. Write: create, update or delete events and RSVP after confirmation; guests are not emailed unless the user asks. `calendar.events` is narrower than `calendar` (no calendar or ACL management).

### `.../auth/documents.readonly` / `.../auth/documents`
Read a Google Doc the user references by link; create documents and append or replace text after confirmation, guarded against overwriting concurrent edits.

### `.../auth/spreadsheets.readonly` / `.../auth/spreadsheets`
Read ranges the user points to; write or append rows after confirmation. Values are written literally unless the user asks for formulas.

### `.../auth/presentations.readonly` / `.../auth/presentations`
Read slide text and speaker notes; create decks, add slides and replace text after confirmation.

### `.../auth/tasks.readonly` / `.../auth/tasks`
List tasks; create, update, complete and delete tasks after confirmation.

### `.../auth/contacts.readonly` / `.../auth/contacts`
Look up a contact's email or phone when the user asks to write to or meet them; create and update contacts after confirmation. No deletion.

### Why read and write scopes both
The user picks the level per product and account; only that level's scope is requested, and the app asks again (incremental authorisation) when the user raises it.

## §3 Restricted — `pi-dashboard-dev-app` only

### `.../auth/gmail.readonly`
Gmail level "Read": the user asks the agent to find and read mail ("summarise unread mail from my accountant this week", "save the invoice PDF from X into my project"). Requires search queries, message bodies and attachments. `gmail.metadata` excludes bodies and attachments and does not support search queries.

### `.../auth/gmail.compose`
Gmail level "Draft": the agent creates drafts, after confirmation, for the user to review and send from Gmail; the app does not send at this level. `gmail.send` cannot create drafts.

### `.../auth/gmail.modify`
Gmail level "Send/organise": send or reply after the user confirms recipients, subject and body; user-confirmed label changes, archive, mark read, move to trash. No narrower scope permits label changes. Permanent deletion is not offered.

### `.../auth/gmail.settings.basic`
Opt-in per account ("Manage filters"): list filters and create or delete filters the user confirms (e.g. "archive newsletters from X"). Filter actions are limited to labels; forwarding is not supported. Not requested unless the user enables filters.

### Security assessment
`pi-dashboard-dev-app` is an installed (Desktop) client with no developer backend: tokens and Gmail data stay on the user's device. Content goes to a third party only when the user asks the agent to work with it, and only to the AI model provider the user configured. If Google nevertheless requires CASA, follow Phase 5 of the archived kit README.
