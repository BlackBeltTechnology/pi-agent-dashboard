# Spec Delta

## MODIFIED Requirements

### Requirement: Get started in the Settings rail
While setup is unfinished and not skipped on this device, the Settings rail and the phone Settings list (never Folder settings) SHALL show "Get started" with a "<k> of 3" pill; k counts done steps among Connect a model, Default model and Project folder, for every preset. It SHALL close Settings and open the start page at the next unfinished step, with progress kept. There SHALL be no separate "Continue setup" page. While setup is skipped on this device, the same slot SHALL show "Run setup again", which SHALL clear the stored skip and open the setup at the next unfinished step. Neither entry SHALL show once setup is finished.

#### Scenario: Resume from Settings
- **GIVEN** "Only this computer" is saved and Connect a model is done
- **WHEN** the user activates "Get started 1 of 3" in the Settings rail
- **THEN** the start page SHALL open at Default model with "Get started 2 of 3 · Default model"
- **AND** the first two indicator bars SHALL show as done

#### Scenario: Phone preset still counts three
- **GIVEN** "This computer and my phone" is saved and Connect a model is done
- **THEN** the rail SHALL show "Get started 1 of 3" (the six indicator steps do not change the count)

#### Scenario: Run setup again after a skip
- **GIVEN** setup is unfinished and was skipped on this device
- **WHEN** the user activates "Run setup again" in the Settings rail or the phone Settings list
- **THEN** the stored skip SHALL be cleared and the setup SHALL open at the next unfinished step
- **AND** a later reload SHALL show the setup on the start page again

#### Scenario: Hidden when done
- **GIVEN** Connect a model, Default model and Project folder are done
- **THEN** the rail SHALL show neither Get started nor Run setup again and the start page SHALL NOT show setup
