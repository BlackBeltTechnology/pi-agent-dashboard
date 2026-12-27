# Spec Delta

## ADDED Requirements

### Requirement: The aggregate checks rerun records and the stress job
On a pull request, the CI aggregate check SHALL require a readable rerun record from every unit shard that ran tests, which is all of them when the selection could not list tests, and SHALL require the stress job to succeed. On any other event it SHALL expect no record and SHALL accept a skipped stress job.

#### Scenario: Record is missing
- **WHEN** a pull request run has a green unit matrix but one shard that ran tests stored no record
- **THEN** the aggregate SHALL fail naming the shard

#### Scenario: Empty shard
- **WHEN** the selection lists tests, a shard had no assigned files, and it stored no record
- **THEN** the aggregate SHALL NOT report it

#### Scenario: Push to develop
- **WHEN** the stress job is skipped and no records exist on a push to `develop`
- **THEN** the aggregate SHALL NOT report either

#### Scenario: Stress job skipped on a pull request
- **WHEN** the stress job is skipped or cancelled on a pull request
- **THEN** the aggregate SHALL fail naming the stress job

#### Scenario: Selection could not list tests
- **WHEN** `enumerated` is false on a pull request and one of the four shards stored no record
- **THEN** the aggregate SHALL fail naming that shard
