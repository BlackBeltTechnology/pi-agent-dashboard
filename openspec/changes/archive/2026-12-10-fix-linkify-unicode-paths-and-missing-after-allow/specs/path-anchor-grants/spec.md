## MODIFIED Requirements

### Requirement: A filesystem denial body names what a grant would store and, to a trusted caller, its prompt outcome

A filesystem denial body SHALL name its subject in exactly the canonical form a
grant for it would be stored in, except when the subject is an existing
non-directory, where the body SHALL name that resource's canonical path and a
grant would store its directory. To a caller that is authenticated or genuinely
local, the body SHALL also carry a prompt outcome from a closed set
(`cannot-ask`, `off`, `not-enforced`, `ineligible`, `busy`, `throttled`,
`recently-answered`, `allowed-elsewhere`, `declined`, `unanswered`,
`ungrantable`, `grant-failed`, `allowed-but-refused`, `allowed-but-missing`, `unavailable`), carried
identically at sites that suspend requests and at sites that cannot, stating why
the request was not admitted through a dialog. An ungrantable subject SHALL be
reported as `ungrantable` at any site where the access-grant coordinator is
installed; otherwise a site that cannot suspend a request SHALL report
`cannot-ask`. The predicate deciding disclosure SHALL be the
one that governs the access block of the health endpoint, and it SHALL be
evaluated at every site that returns a denial body carrying remedy fields,
including sites that cannot suspend a request. An allowing answer whose re-evaluation still refuses the read SHALL be reported as
`allowed-but-missing` when the requested path does not exist and lies within the
subject the operator allowed (compared in canonical form), and as
`allowed-but-refused` otherwise. A reason outside the known mapping SHALL be reported as
`unavailable`. Existing body fields SHALL keep their names.

#### Scenario: A symlinked directory is named by its canonical path

- **GIVEN** a denied path under a directory that resolves through a symlink (for example `/tmp` to `/private/tmp`)
- **WHEN** the denial body is returned
- **THEN** its subject SHALL be the resolved directory

#### Scenario: The body and the dialog name the same subject

- **GIVEN** an eligible filesystem denial that raises a dialog
- **WHEN** the denial body and the dialog request are compared
- **THEN** they SHALL name the same subject

#### Scenario: A canonical body still binds a grant

- **GIVEN** a denial body naming a canonical subject
- **WHEN** a grant is requested for that subject with the denial's identifier
- **THEN** the grant SHALL be accepted

#### Scenario: The outcome is withheld from an untrusted caller

- **GIVEN** a caller admitted to the file route that is neither authenticated nor genuinely local
- **WHEN** a filesystem read is denied
- **THEN** the body SHALL NOT carry a prompt outcome

#### Scenario: Prompting disabled is reported to a local caller

- **GIVEN** prompting is disabled and a genuinely local caller
- **WHEN** a filesystem read is denied at a site that can suspend requests
- **THEN** the body's prompt outcome SHALL be `off`

#### Scenario: Report mode is reported distinctly

- **GIVEN** prompting is enabled, the host gate is in report mode, and a genuinely local caller
- **WHEN** a filesystem read is denied at a site that can suspend requests
- **THEN** the body's prompt outcome SHALL be `not-enforced`

#### Scenario: A recently answered subject is reported

- **GIVEN** a subject whose dialog was answered moments ago and a genuinely local caller
- **WHEN** an eligible read of that subject is denied again
- **THEN** the body's prompt outcome SHALL be `recently-answered`

#### Scenario: A site that cannot suspend reports it

- **GIVEN** a genuinely local caller and a grantable subject
- **WHEN** a read is denied at a site that cannot suspend a request
- **THEN** the body's prompt outcome SHALL be `cannot-ask`

#### Scenario: Ungrantable wins over a site that cannot suspend

- **GIVEN** a genuinely local caller and an ungrantable subject
- **WHEN** a read is denied at a site that cannot suspend a request
- **THEN** the body's prompt outcome SHALL be `ungrantable`

#### Scenario: A request joining an existing entry reports its own eligibility

- **GIVEN** a genuinely local caller, prompting enabled, the host gate enforcing, and a pending entry for a directory
- **WHEN** a declared-ineligible read of another file in that directory is denied
- **THEN** the body's prompt outcome SHALL be `ineligible`

#### Scenario: Every denial body site applies the disclosure predicate

- **GIVEN** a caller that is neither authenticated nor genuinely local
- **WHEN** a read is denied at any site that returns a denial body carrying remedy fields, including the session-file read
- **THEN** the body SHALL NOT carry a prompt outcome

#### Scenario: An allowed read of a missing file names its absence

- **GIVEN** a genuinely local caller, an eligible read of a file that does not exist, and an operator who allows its directory
- **WHEN** the re-evaluated read is still refused
- **THEN** the body's prompt outcome SHALL be `allowed-but-missing`

#### Scenario: An allowed read refused for another reason stays allowed-but-refused

- **GIVEN** an eligible read whose subject is swapped for a symlink to an unallowed directory before the answer
- **WHEN** the operator allows and the re-evaluated read is still refused
- **THEN** the body's prompt outcome SHALL be `allowed-but-refused`
