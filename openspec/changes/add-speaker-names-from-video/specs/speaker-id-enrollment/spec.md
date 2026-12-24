# Speaker ID Enrollment

## ADDED Requirements

### Requirement: Enrolling from a partly named transcript

When a transcript names at least one speaker, its anonymous labels may cover the same people. Enrollment from such a transcript SHALL NOT store anonymous speakers other than the one being enrolled.

#### Scenario: Leftover lines are not stored as a stranger
- **WHEN** a person is enrolled from a transcript where other lines are still `Speaker 1`
- **THEN** no contribution SHALL be stored for `Speaker 1`

#### Scenario: Anonymous target in a partly named transcript
- **WHEN** `Speaker 2` of a partly named transcript of a new recording is enrolled as `Carol`
- **THEN** a contribution SHALL be stored under `Carol`
- **AND** the other anonymous speakers SHALL NOT be stored

#### Scenario: Whole transcript with names
- **WHEN** enrollment is given a transcript that carries any name, without choosing a label
- **THEN** the command SHALL refuse and list the available labels

#### Scenario: Fully anonymous transcript
- **WHEN** a person is enrolled from a transcript without any name
- **THEN** the other speakers SHALL be stored without a name, as before

## MODIFIED Requirements

### Requirement: Erasure of stored biometric-derived data

Enrollment deliberately embeds the source recording's other speakers to keep the
centering pool multi-speaker, so the library accumulates derived data about
people who were never enrolled. The tool SHALL therefore provide erasure: a named
voiceprint SHALL be removable, and a source recording's contribution to the
cohort SHALL be removable exactly rather than approximately. The library SHALL
record which recordings the cohort holds.

#### Scenario: Named voiceprint is removed

- **WHEN** a voiceprint is forgotten by name
- **THEN** its vector and source list SHALL be gone from the library
- **AND** later labeling SHALL NOT assign that name

#### Scenario: A recording's cohort contribution is removed exactly

- **WHEN** a source recording's contribution is forgotten
- **THEN** the resulting cohort mean SHALL equal the mean derived from the
  remaining contributions alone, not an approximation of it
- **AND** the recording SHALL no longer be listed in the cohort

#### Scenario: Forgetting a person removes their embeddings from the pool

- **WHEN** a voiceprint is forgotten by name
- **THEN** the cohort contributions recorded against that name SHALL also be
  removed
- **AND** every anonymous contribution of the recordings that person was enrolled
  from SHALL be removed, since it may be the same person
- **AND** the cohort SHALL retain the contributions bound to another name, or
  labelled with another name in the transcript

#### Scenario: Second person enrolled from one recording is forgotten

- **WHEN** Anna and then John are enrolled from the same recording, from one
  transcript or from two different ones, and John is forgotten by name
- **THEN** no contribution of that recording SHALL remain that is anonymous or
  labelled `John`
- **AND** Anna's contribution SHALL remain

#### Scenario: Person enrolled from a clip is forgotten

- **WHEN** a person is enrolled from a time range of a recording that has already
  contributed, and is then forgotten by name
- **THEN** no anonymous contribution of that recording SHALL remain

#### Scenario: Person enrolled by an older version

- **WHEN** a voiceprint was created by an older version, whether or not it was
  extended since, and is forgotten by name
- **THEN** the command SHALL remove the voiceprint and the contributions bound to
  the name
- **AND** SHALL report that unnamed contributions may remain and how to remove
  them by recording

#### Scenario: Recordings are remembered when a voiceprint is replaced

- **WHEN** John is enrolled from one recording, enrolled again from a second one
  with the replace option, and then forgotten by name
- **THEN** no anonymous contribution of either recording SHALL remain

#### Scenario: Named in the transcript but never enrolled

- **WHEN** a transcript labelled `John` contributed his voice while someone else
  was enrolled, and `John` is forgotten by name
- **THEN** that contribution SHALL be removed

#### Scenario: Nothing matches

- **WHEN** no stored data matches the given name or recording
- **THEN** the command SHALL fail and say so

#### Scenario: Recording emptied by forgetting a person

- **WHEN** forgetting a person leaves a recording without contributions
- **THEN** that recording SHALL be able to contribute again

#### Scenario: Forgetting a recording by the listed id

- **WHEN** the id printed by the library listing is given to forget a recording
- **THEN** exactly that recording's contributions SHALL be removed
- **AND** the listing SHALL show stored recordings also when no voiceprint exists

#### Scenario: Unnamed contributions are not erasable by name

- **WHEN** the cohort holds a contribution from a speaker who was never enrolled
  and therefore carries no name
- **THEN** listing the library SHALL show that contribution as unnamed
- **AND** removing it SHALL require forgetting its source recording, or a person
  enrolled from that recording

#### Scenario: A forgotten recording may contribute again

- **WHEN** a recording's contribution has been forgotten and enrollment runs
  against that media again
- **THEN** it SHALL contribute again rather than be rejected as already seen

#### Scenario: Mixed-model contributions are refused, not discarded

- **WHEN** the active model differs from the model recorded on a stored cohort
  contribution
- **THEN** the run SHALL be refused
- **AND** the stored contributions SHALL NOT be silently reset

#### Scenario: Erasure is order-independent

- **WHEN** the mean is derived from stored contributions
- **THEN** they SHALL be summed in a defined, stable order so that the result
  does not depend on storage or iteration order

#### Scenario: The same audio does not contribute twice

- **WHEN** enrollment runs against a recording whose content was already
  contributed, reached by a different path or filename
- **THEN** the cohort SHALL be unchanged

#### Scenario: Cohort contents are inspectable

- **WHEN** the library is listed
- **THEN** the cohort size and the recordings contributing to it SHALL be shown

### Requirement: Channel-compensated scoring

Similarity SHALL be computed after subtracting a mean embedding derived from a
multi-speaker pool from both compared vectors. A single speaker's own mean SHALL
NOT be used. When the library-wide cohort is too small to be trusted, or is
dominated by one speaker, the tool SHALL fall back to the mean of the recording
being labeled and SHALL report that it has done so and why.

#### Scenario: Cohort mean is used once large enough

- **WHEN** the cohort holds at least the minimum number of embeddings and is not
  dominated by one speaker
- **THEN** the library-wide mean SHALL be used for both voiceprints and clusters

#### Scenario: Small cohort falls back and says so

- **WHEN** the cohort is below the minimum
- **THEN** the recording's own multi-speaker mean SHALL be used
- **AND** the fallback SHALL be reported
- **AND** the absolute threshold SHALL be raised by the margin minimum, since
  the calibrated thresholds were not measured in that space

#### Scenario: A dominated pool cannot supply a centering mean

- **WHEN** the cohort cannot be used, and the recording holds fewer than two
  speakers or one speaker exceeds the dominance share of its audio duration, so
  its mean approximates a single speaker's own mean
- **THEN** the tool SHALL report that it cannot compensate
- **AND** SHALL rename nothing

#### Scenario: The dominance test applies to the cohort too

- **WHEN** a cohort has reached the minimum embedding count but is dominated by
  one speaker or holds only one
- **THEN** it SHALL be rejected as a centering pool on the same terms as a
  recording-level pool
- **AND** the recording's own mean SHALL be used as for a small cohort, with the
  same raised threshold
- **AND** the report SHALL name dominance as the reason, not a small cohort

#### Scenario: Single-cluster recording

- **WHEN** a recording yields only one cluster, so no multi-speaker mean exists
  for it and the cohort is unavailable
- **THEN** the tool SHALL report that it cannot compensate rather than centering
  on that speaker's own mean
