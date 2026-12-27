## ADDED Requirements

### Requirement: Terminals of delegated sessions run in the task container
A terminal tab or an inline terminal opened in a delegated session SHALL run a shell in that task's container as the agent's user, in the session's folder. No shell SHALL start on the dashboard host for such a request. Naming, replay, resize, limits per user and the kept text of an inline terminal SHALL be as for a host terminal. The terminal SHALL end when its connection to the worker or the task ends.

#### Scenario: Open and type
- **WHEN** a client with tier `operate` opens a terminal in a running delegated session and types `pwd`
- **THEN** the shell SHALL print the folder in which the agent was started

#### Scenario: Task cannot serve a terminal
- **WHEN** an inline terminal is requested for a delegated session whose task ended or whose worker is offline
- **THEN** the client SHALL get a `terminal_error` with the reason, and no process SHALL start on the dashboard host

#### Scenario: Close on a Windows dashboard
- **WHEN** the user closes such a terminal and the dashboard runs on Windows
- **THEN** no process on the dashboard host SHALL be ended

#### Scenario: Resize
- **WHEN** the user resizes the terminal
- **THEN** a program in the container SHALL see the new size

#### Scenario: Worker connection lost
- **WHEN** the connection to the worker drops while a terminal is open
- **THEN** the terminal SHALL end, the shell in the container SHALL be ended, and an inline terminal SHALL keep its text

#### Scenario: Idle child with an open terminal
- **WHEN** a finished child task reaches its idle stop time while a terminal is open in it
- **THEN** the task SHALL stop as without the terminal
