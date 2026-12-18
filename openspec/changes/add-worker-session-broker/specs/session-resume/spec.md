## ADDED Requirements

### Requirement: Worker sessions resume and fork on a worker
Resume, fork and fork-from-entry of a worker-backed session SHALL use the existing protocol messages. Resume of a resumable task SHALL restart the same task on its worker at the same cwd from `pi/<taskId>` and the retained session file, with the generation incremented. Fork, or resume when the original worker is offline or the retention has passed, SHALL create a new worker task based on `refs/worker/<taskId>`. Its session file SHALL come from the worker or from the server-retained transcript.

#### Scenario: Resume on the same worker
- **WHEN** a user resumes an ended worker session within its retention while its worker is online
- **THEN** the same task id SHALL restart on that worker with generation + 1, and the resumed pi SHALL continue the same session file

#### Scenario: Fork to a new task
- **WHEN** a user forks a worker session
- **THEN** a new task SHALL start from the source task's latest returned head, with a copy of the source session file, and the source task SHALL be unaffected

#### Scenario: Original worker gone
- **WHEN** a user resumes an ended worker session whose worker is offline
- **THEN** the resume SHALL be offered as a fork onto another worker seeded from `refs/worker/<taskId>` and the retained transcript, or refused with `worker_offline` when no worker is available
