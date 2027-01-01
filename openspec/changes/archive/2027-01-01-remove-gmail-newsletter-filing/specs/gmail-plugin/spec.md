## MODIFIED Requirements

### Requirement: Confirmed writes
Every write operation (draft, send, reply, modify, trash, filter create, filter delete) SHALL ask the user to confirm. A message write SHALL show the account, recipients or targets, subject and a body preview; a label change or trash SHALL show the account and its targets; a filter create or delete SHALL show the account, the filter's exact criteria and actions, and that the filter applies to all future matching mail. The operation SHALL be blocked when no interactive UI is available. A denial, dismissal or confirmation timeout SHALL leave the mailbox unchanged.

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

Create and delete are confirmed writes; the delete confirmation SHALL show the criteria and actions of the filter being deleted.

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

## REMOVED Requirements

### Requirement: Opt-in unattended newsletter filing
**Reason**: It allowed Gmail writes without a confirmation, which contradicts the privacy page and the Google OAuth verification text.
**Migration**: None; the option was never released. A leftover `newsletterFiling` key has no effect.

### Requirement: The server decides who may file unattended
**Reason**: It allowed Gmail writes without a confirmation, which contradicts the privacy page and the Google OAuth verification text.
**Migration**: None; the option was never released. A leftover `newsletterFiling` key has no effect.

### Requirement: Unattended filing stays within newsletters
**Reason**: It allowed Gmail writes without a confirmation, which contradicts the privacy page and the Google OAuth verification text.
**Migration**: None; the option was never released. A leftover `newsletterFiling` key has no effect.

### Requirement: Unattended filters match only newsletter senders
**Reason**: It allowed Gmail writes without a confirmation, which contradicts the privacy page and the Google OAuth verification text.
**Migration**: None; the option was never released. A leftover `newsletterFiling` key has no effect.

### Requirement: Unattended moves cover only already filtered mail
**Reason**: It allowed Gmail writes without a confirmation, which contradicts the privacy page and the Google OAuth verification text.
**Migration**: None; the option was never released. A leftover `newsletterFiling` key has no effect.
