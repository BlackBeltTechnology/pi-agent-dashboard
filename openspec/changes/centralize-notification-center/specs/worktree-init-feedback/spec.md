# Spec Delta

## MODIFIED Requirements

### Requirement: Concurrent runs surface together
The client SHALL list every init run in the "In progress" section of the notification center, with a summary count and each `cwd` shown independently with its folder name, phase and last output line. While a run is running, the notification control SHALL show a progress glyph, still under reduced motion. When a listed run changes to failed, whether the server, the request or the snapshot after a reconnect reports it, exactly one error toast SHALL name the folder. Runs of one server SHALL NOT show after a switch to another. A failed run SHALL stay listed until it is retried or dismissed. An approval of a setup script that was refused, or that got no answer, SHALL be listed as "Script not approved" or "Approval not confirmed" instead of a failure code, and SHALL NOT show an error toast, because no run failed.

#### Scenario: Multiple runs stack
- **WHEN** two or more init runs are active for different cwds
- **THEN** the section SHALL show one row per `cwd` and a summary count
- **AND** the section SHALL remain while any run is still running or failed-unacknowledged

#### Scenario: Run fails while the panel is closed
- **GIVEN** a running init for `/repo/wt-a` and a closed panel
- **WHEN** the run fails
- **THEN** an error toast SHALL name `wt-a`, and the section SHALL list the run as failed with a Dismiss control

#### Scenario: Run fails while the connection is down
- **GIVEN** a listed running init and a lost connection
- **WHEN** the run fails and the connection returns
- **THEN** one error toast SHALL name its folder

#### Scenario: Approval that did not go through
- **GIVEN** the user approved a setup script for `/repo/wt-a`
- **WHEN** the approval is refused, or no answer arrives
- **THEN** the section SHALL list `wt-a` as "Script not approved" or "Approval not confirmed" respectively, with a Dismiss control and without a failure code
- **AND** no error toast SHALL show

#### Scenario: Old failure after a reload
- **GIVEN** the server still reports a failed run
- **WHEN** the page loads
- **THEN** the section SHALL list it and no toast SHALL show
