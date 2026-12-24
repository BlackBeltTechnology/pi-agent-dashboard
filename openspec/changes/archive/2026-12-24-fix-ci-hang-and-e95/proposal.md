# Proposal

## Why

Two CI failures hit pull requests at random.

- **E95** (`provider-routes-masked-key.test.ts`) failed three times on two unrelated pull requests. A `PUT /api/providers` in an earlier test starts a background completion test. On a slow runner it is still loading the model registry when E95 runs, reads the provider E95's setup saved, and sends a request that E95's fetch spy counts. Reproduced by slowing the registry start by 1.5 s.
- **`unit-windows`** hung in the vitest step in 2 of the last 25 `develop` runs. It normally takes 4 minutes. GitHub cancelled it after 55 minutes and the log was lost, so the cause is unknown.

## What Changes

- The E95 test file no longer starts background completion tests.
- The Windows vitest step runs under a 20-minute deadline. Past it, the step prints the running processes, kills the process tree and fails, so the log survives. This does not fix the hang; it makes the next one short and diagnosable.

## Capabilities

### Modified Capabilities

- `ci-cd-pipeline`: the Windows pool job ends a hung test run itself.

## Non-goals

- The cause of the Windows hang.
- `unit-macos`, which has not been seen to hang.

## Discipline Skills

- `systematic-debugging`: the E95 cause was reproduced before the fix.
