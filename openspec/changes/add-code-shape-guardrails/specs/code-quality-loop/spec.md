# Spec Delta

## ADDED Requirements

### Requirement: Function size is measured in syntax tokens

A deterministic check SHALL measure every outermost function in the TypeScript files under each package's `src`. Size
SHALL be the number of syntax tokens, so comments, blank lines and line breaks do not affect it. Test files, test
support and type declarations SHALL NOT be measured. Generated and vendored directories SHALL be left out only when
their exact path is in the committed baseline.

#### Scenario: Comments and formatting do not count

- **WHEN** comments are added to a function, or its lines are joined or split
- **THEN** its size is unchanged

#### Scenario: Nested functions count towards their parent

- **WHEN** code moves from a function's body into a function nested inside it
- **THEN** the outer function's size does not decrease

#### Scenario: Hand-written code in a directory called generated

- **WHEN** a file is in a `generated` directory whose path is not in the baseline
- **THEN** its functions are measured

#### Scenario: Files that are not shipped code

- **WHEN** a file is under `__tests__`, `__fixtures__`, `__mocks__` or `test-support`, or matches `*.test.*`, `*.spec.*` or `*.d.ts`
- **THEN** its functions are not measured

### Requirement: Function size is ratcheted per function

A function above 2,500 tokens SHALL have a recorded limit in a committed baseline. The check SHALL fail when a function
exceeds its recorded limit, or exceeds 2,500 tokens without one. Each function SHALL be judged on its own; a total SHALL
NOT be used. A function above 2,500 tokens that has no name, or shares its name with another one above it in the same
file, SHALL fail the check.

#### Scenario: Recorded function grows

- **WHEN** a function with a recorded limit of 5,000 has 5,001 tokens
- **THEN** the check exits non-zero
- **AND** names the file, the function, its limit and its current size

#### Scenario: New oversized function

- **WHEN** a function with no recorded limit has 2,501 tokens
- **THEN** the check exits non-zero

#### Scenario: Oversized function without a name

- **WHEN** an anonymous function has 2,501 tokens
- **THEN** the check exits non-zero and asks for a name

#### Scenario: Shrinking one function does not pay for another

- **WHEN** one recorded function shrinks by 500 tokens and another grows by 1
- **THEN** the check exits non-zero for the one that grew

#### Scenario: Missing or malformed baseline

- **WHEN** the baseline is absent, unparseable, holds a limit that is not a finite number, or a threshold above 2,500
- **THEN** the check exits non-zero
- **AND** does not adopt the current measurements as a new baseline

### Requirement: A substantial reduction is locked in

The check SHALL fail when a recorded function is more than 10 percent below its limit, is at or below 2,500 tokens, or no
longer exists, until the baseline is updated. A smaller reduction SHALL be reported without failing. The check's write
mode SHALL only lower limits, remove entries, and move an entry to another file for a function with the same name and no
more tokens than its limit.

#### Scenario: Function is split

- **WHEN** a recorded function with a limit of 5,000 shrinks to 4,499 tokens and the baseline still says 5,000
- **THEN** the check exits non-zero and names the write mode

#### Scenario: Small reduction

- **WHEN** a recorded function with a limit of 5,000 shrinks to 4,500 tokens
- **THEN** the check exits zero and reports the function

#### Scenario: Write mode after growth

- **WHEN** the write mode runs while a recorded function is above its limit
- **THEN** that limit is not raised and the check still exits non-zero

### Requirement: The function-size baseline is never loosened

Compared with a base revision, the check SHALL reject a baseline that raises a limit, raises the 2,500-token threshold,
adds an excluded path, or adds an entry. An added entry SHALL be accepted only when it replaces a removed entry for the
same function name in another file, and its limit is not above the removed one. Each removed entry SHALL justify at most
one added entry. A base revision that cannot be read SHALL fail the comparison.

#### Scenario: Limit, threshold or exclusion loosened

- **WHEN** a change raises a recorded limit, raises the threshold, or adds an excluded path
- **THEN** the comparison exits non-zero and names what was loosened

#### Scenario: Function moved to another file

- **WHEN** a recorded function moves to another file with its name and an equal or lower limit
- **THEN** the comparison exits zero

#### Scenario: Removed limit is not reusable in the same file

- **WHEN** a recorded entry is removed and an entry with another function name is added for the same file
- **THEN** the comparison exits non-zero

#### Scenario: Entry added for a new function

- **WHEN** a change adds an entry that replaces no removed entry
- **THEN** the comparison exits non-zero

#### Scenario: First introduction

- **WHEN** the base revision exists and has no baseline file
- **THEN** the comparison exits zero

#### Scenario: Base revision cannot be resolved

- **WHEN** the base revision is misspelled or was not fetched
- **THEN** the comparison exits non-zero and says so

### Requirement: The function-size ratchet gates before merge

The function-size check and the comparison against the base revision SHALL both run in the `ship-it` enforcer step, and as
blocking steps for every pull request to the base branch. Workflow runs without a pull request SHALL run the check without the comparison.
Both SHALL need no model call, and no network beyond fetching the base revision.

#### Scenario: Regression reaches the enforcer

- **WHEN** the enforcer step runs on a tree where a recorded function grew
- **THEN** the change does not proceed to the review step

#### Scenario: Regression reaches a pull request

- **WHEN** a pull request makes a recorded function grow, or loosens the baseline
- **THEN** its workflow fails

#### Scenario: Push to the base branch

- **WHEN** the workflow runs for a push with no pull request
- **THEN** the check runs and the comparison is skipped
