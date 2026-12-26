# Spec Delta

## Purpose
Lets a user sign the dashboard host's gcloud in to one or more Google Cloud accounts from any browser, choose which one agents use, and see what is signed in, without a terminal.

## ADDED Requirements

### Requirement: Google Cloud accounts list
The Google accounts settings page SHALL show a "Google Cloud accounts" section with one row for every gcloud configuration on the dashboard host that has a user account, including those made in a terminal, and one for every signed-in user account without a configuration. Each row SHALL show its name, email, project and status, and the row gcloud uses by default SHALL be marked as the default.

#### Scenario: Account from a terminal login
- **WHEN** gcloud on the host was signed in to `bmiller@rackinspect.io` in a terminal and the user opens the page
- **THEN** the section SHALL list that account with its project and mark it as the default

#### Scenario: Account without a name yet
- **WHEN** gcloud is signed in to an account that no gcloud configuration uses
- **THEN** the section SHALL list it with a suggested name, and saving a name or project SHALL create the configuration without changing the default

#### Scenario: One account in two configurations
- **WHEN** the configurations `prod` and `staging` both use `bmiller@rackinspect.io` and the user makes another account the default
- **THEN** both rows SHALL stay, each with its own name and project

#### Scenario: Nothing signed in
- **WHEN** gcloud has no signed-in account
- **THEN** the section SHALL show one "Sign in to Google Cloud" action

### Requirement: The list reads and warns, nothing more
Opening the page SHALL NOT change any gcloud setting. The section SHALL state that agents get the listed accounts' full Google Cloud access. A configuration with a service account SHALL be listed without actions.

#### Scenario: Page opened
- **WHEN** the user opens the page on a host with existing configurations
- **THEN** gcloud's active configuration and every configuration's account and project SHALL be the same as before

### Requirement: The list appears before its checks
The rows with name, email, stored project and default SHALL appear within 5 seconds of opening the section, without waiting for Google. Status and project choices SHALL fill in afterwards, and a slow or failing check of one account SHALL NOT hold back the others.

#### Scenario: Google is slow
- **WHEN** 10 accounts are signed in and Google takes 30 seconds to answer
- **THEN** all 10 rows SHALL appear within 5 seconds, each showing that its status is being checked

### Requirement: Sign-in from any browser
The user SHALL be able to sign in by opening Google's page from the dialog, copying the code Google shows and pasting it into the dialog. The steps SHALL be the same from a browser on the dashboard host and from a remote one, and SHALL NOT open a browser on the dashboard host. The dialog SHALL also offer to copy the link. After sign-in the dialog SHALL show the account's email and let the user choose a project and a name.

#### Scenario: Remote browser
- **WHEN** a user on another computer starts the sign-in, approves in Google's page and pastes the code
- **THEN** the account SHALL be signed in on the dashboard host and appear in the list
- **AND** no browser window SHALL open on the dashboard host

#### Scenario: Code not accepted
- **WHEN** Google refuses the pasted code
- **THEN** the dialog SHALL say so at the code field and offer a new sign-in link, because the old link cannot be used again

#### Scenario: Many projects
- **WHEN** the account can see 200 or more projects
- **THEN** the user SHALL be able to find one by typing part of its name or ID

#### Scenario: Projects cannot be listed
- **WHEN** the account is signed in but its projects cannot be listed
- **THEN** the dialog SHALL let the user type a project ID or continue without one

### Requirement: Several accounts at once
Signing in another account SHALL NOT sign out, replace or change any other account, and SHALL NOT change the default unless the user chooses that. When gcloud has no default account, the saved account SHALL become the default. Signing in again with an account already in the list SHALL renew it, keeping the name and project of every row that uses it.

#### Scenario: Second account
- **WHEN** `bmiller@rackinspect.io` is the default and the user signs in `ben.miller@northwind-rail.com` without choosing "Make this the default account"
- **THEN** both SHALL be listed and `bmiller@rackinspect.io` SHALL stay the default

#### Scenario: Same account again
- **WHEN** the user signs in with an account already in the list
- **THEN** no row SHALL be added, and its rows SHALL keep their name and project

### Requirement: Name, project and default
The user SHALL choose a name when adding an account and SHALL be able to change its project and which one is the default later. An existing name SHALL NOT be changed. Names SHALL be unique and SHALL be refused with a reason when gcloud would not accept them. A command run with the account's name as its gcloud configuration SHALL use that account and project, whatever the default is. The page SHALL say that the default applies to every pi session and terminal on the host.

#### Scenario: One command with another account
- **WHEN** the default is `work` and an agent runs `gcloud --configuration=northwind projects list`
- **THEN** the command SHALL use the `northwind` account and the default SHALL stay `work`

#### Scenario: Invalid name
- **WHEN** the user enters the name `My Work`
- **THEN** saving SHALL be refused with the allowed form (lowercase letters, digits and dashes, starting with a letter)

### Requirement: Sign out
Signing out SHALL ask first, naming the account and stating that every pi session and terminal on the host loses it. It SHALL also name every configuration that uses the account. It SHALL sign out that account only. When the default is signed out and other accounts remain, the user SHALL choose the new default in the same dialog. A gcloud configuration the dashboard did not create SHALL NOT be deleted; it SHALL keep its account and project and stay listed as "Sign in again".

#### Scenario: Sign out one of two
- **WHEN** the user signs out `northwind`, added in the dashboard, while `work` is the default
- **THEN** `northwind` SHALL disappear and `work` SHALL keep working as the default

#### Scenario: Only account signed out
- **WHEN** the only account, in a configuration the user made, is signed out
- **THEN** its row SHALL stay as "Sign in again" and no other configuration SHALL change

### Requirement: Expired sign-in is visible
An account whose sign-in no longer works SHALL show "Sign in again". Other accounts SHALL be unaffected. A check that fails for another reason, such as no network, SHALL NOT be reported as expired.

#### Scenario: Workspace session limit
- **WHEN** Google refuses to renew an account because its session limit passed, or gcloud holds no login for it
- **THEN** that account SHALL show "Sign in again" and the others SHALL stay "Connected"

### Requirement: Problems say what to do
The section SHALL explain a missing gcloud with a link to install it and a "Check again" action. A sign-in left unfinished for 10 minutes SHALL be stopped with a message. When gcloud shows no sign-in link, the dialog SHALL fail with a message instead of waiting. Every ended sign-in SHALL leave no gcloud process running and SHALL leave the other accounts unchanged.

#### Scenario: gcloud missing
- **WHEN** gcloud is not installed on the dashboard host
- **THEN** the section SHALL say it is needed there, link to the installer and offer "Check again"

#### Scenario: Dashboard started from the desktop
- **WHEN** gcloud is installed in the user's login shell path but the dashboard was started without that path
- **THEN** the section SHALL find gcloud

#### Scenario: Cancelled
- **WHEN** the user cancels a sign-in
- **THEN** its gcloud process SHALL end and nothing SHALL be signed in

### Requirement: Sign-in secrets stay private
The pasted code, tokens and gcloud's credential files SHALL NOT appear in logs, API answers, session transcripts or tool results. Reading or changing Google Cloud accounts SHALL need the same access as managing Google accounts in the dashboard.

#### Scenario: Failed sign-in is logged
- **WHEN** a sign-in fails
- **THEN** the log SHALL hold the outcome and SHALL NOT hold the pasted code or the link at any level, nor an email at info level

### Requirement: Agents can choose an account
Agents on the dashboard host SHALL be able to read the list of Google Cloud accounts (name, email, project, status, default) and SHALL be told how to use one for a single `gcloud`, `gsutil` or `bq` command. The answer SHALL contain no credential. Sessions on other computers SHALL be refused, because their gcloud is not the host's.

#### Scenario: Use a named account
- **WHEN** the user asks an agent to "list the projects of northwind"
- **THEN** the agent SHALL be able to learn that `northwind` is a signed-in account and run the command with it, without changing the default
