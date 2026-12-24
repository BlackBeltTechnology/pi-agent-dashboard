## ADDED Requirements

### Requirement: The Windows pool job ends a hung test run itself
The `unit-windows` vitest step SHALL run under a deadline at least 10 minutes shorter than the job's `timeout-minutes`. Past the deadline the step SHALL print the running processes, kill the process tree it started and fail. Before the deadline the step SHALL keep the command's output and exit code. A leftover process SHALL NOT keep the step running after the command has ended.

#### Scenario: Hung run
- **WHEN** the test command is still running at the deadline
- **THEN** the output SHALL list the running processes
- **AND** the command and its descendants SHALL be killed
- **AND** the step SHALL exit with code 124

#### Scenario: Normal run
- **WHEN** the test command ends before the deadline with exit code 3
- **THEN** the step SHALL exit with code 3 and show the command's output

#### Scenario: Leftover process
- **WHEN** the command exits 0 and a process it started still holds the output open
- **THEN** the step SHALL end with exit code 0
