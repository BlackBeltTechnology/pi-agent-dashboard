# Spec Delta

## ADDED Requirements

### Requirement: Account access edits are applied together
On an account's product table, a level change, turning a product on or off, or a product option toggle SHALL be kept as a pending edit, not applied at once. Apply SHALL send all of the account's pending edits as one product change. Discard SHALL return every control to the account's stored levels.

#### Scenario: Three products, one sign-in
- **WHEN** `a@x.com` has Gmail only and the user sets Calendar to Read, Drive to "Files I pick or create" and Docs to Read, then clicks Apply
- **THEN** exactly one product change is sent for `a@x.com` with Calendar, Drive and Docs, and at most one Google consent starts, requesting the scopes of all three together with the granted ones

#### Scenario: Discard restores stored levels
- **WHEN** the user has pending edits for Calendar and Drive and clicks Discard
- **THEN** both controls show the stored levels again and nothing is sent

#### Scenario: Reverting an edit by hand clears it
- **WHEN** the user sets Calendar to Read and then back to its stored level, or turns Gmail filters on and off again
- **THEN** that product is no longer pending

### Requirement: Pending access edits are visible and never applied silently
While an account has pending edits, it SHALL mark each changed product row with a text label, show how many products changed, and offer Apply and Discard, whose accessible names include the account's email. When a pending edit turns a product on, raises a level or turns an option on, it SHALL say that Google may ask for one sign-in. While pending edits exist, the per-product "Try again" action SHALL be disabled with a visible reason.

#### Scenario: Edits wait for Apply
- **WHEN** the user sets Calendar to Read and does not click Apply
- **THEN** no request is sent, Calendar's row is marked "Changed", and the account shows "1 change not applied" with Apply and Discard

#### Scenario: Try again waits for the draft
- **WHEN** Drive shows `scope_missing` and the account has a pending edit
- **THEN** Drive's "Try again" is disabled and points to visible text saying to apply or discard the changes first

### Requirement: Pending access edits end with the change or the card
An account's pending edits SHALL be dropped when its card collapses or the page unmounts, SHALL be cleared once a product change for that account is accepted (including one sent from the connect dialog), and SHALL be kept when the change is refused.

#### Scenario: Collapse drops the draft
- **WHEN** the user has a pending edit and collapses the account card
- **THEN** the pending edit is discarded and nothing is applied

#### Scenario: Draft cleared after the dialog sends the change
- **WHEN** Apply is refused with `disclosure_required` and the user accepts the disclosure in the connect dialog, which sends the change
- **THEN** the account's pending edits are cleared

#### Scenario: Refused Apply keeps the draft
- **WHEN** Apply is refused with `local_browser_required`
- **THEN** the pending edits stay so the user can apply them from the dashboard's own computer

### Requirement: Mixed consent reply is reported per product
When a consent for several products returns with some granted and some not, while still covering everything the account already relies on, the granted products SHALL apply. The connect dialog SHALL say which products Google did not allow; it SHALL NOT say that nothing changed.

#### Scenario: Calendar granted, Drive unticked
- **WHEN** Apply asks for Calendar and Drive and the user leaves Drive unticked on Google's page
- **THEN** Calendar applies, Drive keeps its previous level with `scope_missing`, and the dialog says Google did not allow Drive

## MODIFIED Requirements

### Requirement: Incremental consent
Applying a product change SHALL take effect at once for every edit that needs no new permission: turning a product off, lowering a level without turning an option on, and, while the grant is valid, any selection it already covers. For the remaining edits it SHALL start at most one consent on the account's client, requesting the union of granted scopes and the scopes those edits require. A change refused before its consent starts SHALL apply nothing; a consent that is cancelled or fails SHALL leave the at-once edits applied. Each consented product's new selection SHALL apply only when Google's reply covers it, else it SHALL fail with `scope_missing` and keep its previous selection. Turning an option on SHALL need consent unless the grant covers it, even when the level is lowered.

#### Scenario: Turn on Calendar for a Gmail account
- **WHEN** `a@x.com` has Gmail and the user sets Calendar to Read and applies
- **THEN** a consent starts with `login_hint=a@x.com`, and on success Gmail keeps working without a new sign-in

#### Scenario: Permission left unticked on an existing account
- **WHEN** the user completes consent without granting the Calendar permission
- **THEN** Calendar stays off and the account shows `scope_missing` for Calendar

#### Scenario: Several products in one consent
- **WHEN** the user applies Calendar Read and Tasks Read together on an account whose grant covers neither
- **THEN** exactly one consent starts and it requests the Calendar and Tasks scopes in the same Google page

#### Scenario: Turn one off while adding another
- **WHEN** `a@x.com` has Gmail and Drive, and the user turns Drive off and sets Calendar to Read, then applies
- **THEN** Drive is off at once, and a consent starts for Calendar

#### Scenario: Refused before consent applies nothing
- **WHEN** a built-in local account is changed from another computer with Drive turned off and Calendar set to Read
- **THEN** the change is refused with `local_browser_required` and Drive stays on

#### Scenario: Products turned off do not block the reply
- **WHEN** the user turns Drive off and sets Calendar to Read, applies, and leaves Drive unticked on Google's page
- **THEN** Calendar applies and Drive stays off; the reply is not treated as narrower

#### Scenario: Cancelled consent keeps the at-once part
- **WHEN** the user applies Gmail send → Read together with Calendar Read and cancels Google's page
- **THEN** Gmail is at Read, and Calendar stays off

#### Scenario: Lowering with filters on still asks Google
- **WHEN** Gmail is at send without filters, the grant lacks `gmail.settings.basic`, and the user sets Gmail to Read with filters on and applies
- **THEN** a consent starts requesting the Read scopes plus `gmail.settings.basic`, and filters are stored as on only after a grant that covers both

### Requirement: Product changes reuse the connect dialog
Applying a product change that needs new Google permissions SHALL open the connect dialog for that account, ticking its current products and every product the change turns on or raises, but not products the change turns off.

#### Scenario: Add Slides to a connected account
- **WHEN** the user sets Slides to Read on `robson@semmi.se` and applies
- **THEN** the dialog opens for that account with Slides ticked

#### Scenario: Add several products to a connected account
- **WHEN** the user sets Slides and Sheets to Read on `robson@semmi.se` and applies
- **THEN** one dialog opens for that account with both Slides and Sheets ticked

#### Scenario: A product turned off is not ticked
- **WHEN** the user turns Drive off and sets Slides to Read on `robson@semmi.se` and applies
- **THEN** the dialog ticks Slides and does not tick Drive

### Requirement: Google accounts page
Settings SHALL contain a "Google accounts" section listing each connected account (email, alias, products summary, status) with an expandable table of products and levels, one primary "Connect a Google account" / "Connect another Google account" button, and the collapsed organisation section. The only other primary button SHALL be Apply in an account's pending-edits bar.

#### Scenario: Account row shows products
- **WHEN** `a@x.com` has Gmail at send and Drive at files
- **THEN** its summary reads "Gmail · Drive" and its table shows the other products off

#### Scenario: Apply is the second primary button only while editing
- **WHEN** no account has pending edits
- **THEN** the section shows exactly one primary button
