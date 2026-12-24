# Proposal

## Why

`unit-windows` went silent four times in two days, ran into the job timeout and lost its log. The 20-minute deadline of `fix-ci-hang-and-e95` did not end it, so the machine itself had stopped.

The Blender lifecycle tests kill every process "below" their launcher. The helper that lists them follows parent process ids only. Windows keeps the id of a dead parent and reuses ids. On a CI machine `wininit.exe`, with the whole CI runner below it, names a dead parent whose id was already in use again. When a launcher gets such an id, the tests kill the runner and core Windows processes.

This was not observed directly, because the log is lost each time. Low memory was ruled out: a normal run never had less than 9.2 of 16.4 GB free.

A second random failure: `question-store.test.ts` expects a random 22-character id not to contain `s1`, which happens by chance about once in 200 runs.

## What Changes

- The helper counts a process as a child only when it is not older than its parent.
- The id test uses a session id that cannot appear by chance.

## Capabilities

### Modified Capabilities

- `ci-cd-pipeline`: tests never kill processes they did not start.

## Discipline Skills

- `systematic-debugging`: two theories were measured before this fix.
