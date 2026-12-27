## ADDED Requirements

### Requirement: Opt-in unattended newsletter filing
The operator MAY name one folder automation, by its folder and name, in the plugin config `newsletterFiling`. The option SHALL be absent by default. In a session of that automation `gmail_filter_create` and `gmail_modify` SHALL run without a confirmation, within the limits of the unattended filing requirements below. Every other write SHALL ask in every session.

#### Scenario: Not configured
- **WHEN** `newsletterFiling` is absent and an automation creates a filter
- **THEN** the user is asked to confirm

#### Scenario: Other writes still ask
- **WHEN** the named automation calls `gmail_send` or `gmail_trash`
- **THEN** the user is asked to confirm

### Requirement: The server decides who may file unattended
The server SHALL decide from the automation identity the host applied to the calling session and the session's real folder, never from the request, and only for a hub-local session. When the decision is negative, missing or fails, the confirmation SHALL apply.

#### Scenario: Only the named automation
- **WHEN** an ordinary session in the same folder, another automation, a global automation of the same name, or an automation of the same name in another folder creates a filter
- **THEN** the user is asked to confirm

### Requirement: Unattended filing stays within newsletters
An unattended call SHALL do exactly one thing: add one label whose name starts with `Newsletters/` and remove `INBOX`. Anything else, and any sender or message outside the limits for unattended filters and moves, SHALL be refused with `unattended_refused`, change nothing and ask nobody.

#### Scenario: Other label refused
- **WHEN** the call adds a label outside `Newsletters/`, adds more than one label, or removes anything but `INBOX`
- **THEN** nothing is changed

### Requirement: Unattended filters match only newsletter senders
An unattended filter SHALL match only on sender, with 1 to 20 full addresses, none at the account's own domain. For each address the newest mail SHALL carry a `List-Unsubscribe` header, and the account SHALL hold no mail from it whose subject has an account, security or billing term. The tool SHALL add a condition that keeps future mail with such a subject in the inbox.

#### Scenario: Newsletter sender filed
- **WHEN** the named automation creates a filter for a sender with an unsubscribe header and only marketing subjects
- **THEN** the filter is created without a prompt and includes the subject condition

#### Scenario: Mixed sender refused
- **WHEN** one address in the request has also sent mail with a security, password, invoice or payment subject
- **THEN** no filter is created and the refusal names that address

#### Scenario: Whole brand or domain refused
- **WHEN** the sender is a display name or a bare domain
- **THEN** no filter is created

### Requirement: Unattended moves cover only already filtered mail
An unattended label change SHALL cover only messages whose sender address an existing filter already files under the same label, that are not starred and whose subject has no account, security or billing term. One message outside these limits SHALL refuse the whole call, and the refusal SHALL name those messages.

#### Scenario: Uncovered or guarded mail stays
- **WHEN** a label change includes a starred message, a message with an invoice subject, or one whose sender no such filter covers, even if its display name imitates one
- **THEN** no message is moved and the refusal names the offending messages

## MODIFIED Requirements

### Requirement: Confirmed writes
Every write operation (draft, send, reply, modify, trash, filter create, filter delete) SHALL ask the user to confirm. The only exception is a filter create or label change allowed by "Opt-in unattended newsletter filing". A message write SHALL show the account, recipients or targets, subject and a body preview; a label change or trash SHALL show the account and its targets; a filter create or delete SHALL show the account, the filter's exact criteria and actions, and that the filter applies to all future matching mail. The operation SHALL be blocked when no interactive UI is available. A denial, dismissal or confirmation timeout SHALL leave the mailbox unchanged.

#### Scenario: Denied send
- **WHEN** the user denies the confirmation for `gmail_send`
- **THEN** no message is sent and the tool reports the denial

#### Scenario: Headless write blocked
- **WHEN** `gmail_trash` is called in a session without an interactive UI
- **THEN** the call is blocked

#### Scenario: Reply threads correctly
- **WHEN** a confirmed `gmail_reply` is sent to a message
- **THEN** the sent message is in the same Gmail thread as the original

#### Scenario: Denied filter create
- **WHEN** the user denies the confirmation for a filter create
- **THEN** no filter is created and the tool reports the denial

### Requirement: Gmail filter tools
Three tools SHALL manage filters, each requiring an explicit account:
- `gmail_filters_list` lists the account's filters (filters option on, any level) and marks its result untrusted;
- `gmail_filter_create` creates a filter (filters option on, level `send`);
- `gmail_filter_delete` deletes a filter by id (filters option on, level `send`).

Create and delete are confirmed writes, except a create allowed by "Opt-in unattended newsletter filing"; the delete confirmation SHALL show the criteria and actions of the filter being deleted.

#### Scenario: Archive rule becomes a filter after confirmation
- **WHEN** the agent asks to create a filter from `newsletter@example.com` that removes `INBOX` on an account at `send` with filters on, and the user confirms
- **THEN** the filter is created in that account and the tool returns its id

#### Scenario: Filter list is untrusted
- **WHEN** filters are listed for an account with filters on
- **THEN** the result declares itself untrusted

#### Scenario: Delete confirmation shows the rule
- **WHEN** the agent asks to delete a filter by id on an account at `send` with filters on
- **THEN** the confirmation shows that filter's criteria and actions before anything is deleted

#### Scenario: Headless filter write blocked
- **WHEN** a filter create is called in a session without an interactive UI
- **THEN** the call is blocked
