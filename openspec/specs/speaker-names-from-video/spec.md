# speaker-names-from-video Specification

## Purpose
Name the lines of a diarized Google Meet or Microsoft Teams transcript from the participant tile that the recording highlights, locally and only where the evidence is strong.

## Requirements

### Requirement: Detect the highlighted participant

`pi-voiceid frames` SHALL find the highlighted participant tile in a Google Meet or Microsoft Teams recording without being given tile positions. It SHALL process the recording locally and SHALL NOT send frames, names or transcript text off the machine.

#### Scenario: Teams grid
- **WHEN** a frame shows a Teams grid with one tile outlined in the speaking colour
- **THEN** that tile SHALL be reported as highlighted

#### Scenario: Highlighted tile cut by the frame edge
- **WHEN** the bottom border of the outlined Teams tile lies outside the frame
- **THEN** the tile SHALL still be reported as highlighted

#### Scenario: Meet tiles beside a shared screen
- **WHEN** a frame shows a Meet shared screen with a column of tiles and one tile has the speaking ring
- **THEN** that tile SHALL be reported as highlighted
- **AND** the shared screen SHALL NOT be reported

#### Scenario: Recording is not 16:9
- **WHEN** the recording has other proportions and the highlighted Teams tile is cut by its bottom edge
- **THEN** the tile SHALL still be reported as highlighted

#### Scenario: Meet sound-wave icon without a ring
- **WHEN** one Meet tile shows only the sound-wave icon and another has the speaking ring
- **THEN** only the tile with the ring SHALL be reported

#### Scenario: App cannot be recognised
- **WHEN** the recording matches neither app clearly and `--app` is not given
- **THEN** the command SHALL fail, ask for `--app`, and write nothing

#### Scenario: No video track
- **WHEN** the resolved media file has no video
- **THEN** the command SHALL fail with a message saying a video is needed, whether or not `--app` is given

#### Scenario: Video track starts late
- **WHEN** the video track starts later than the audio
- **THEN** highlights SHALL still be matched to lines by the time of the recording
- **AND** lines spoken before the first picture SHALL have no evidence

### Requirement: Recognise a participant by the name label

Highlighted tiles SHALL be grouped by the name label shown on them, not by their position. The scan SHALL write one picture showing each group under its own letter with samples from different times of the recording, up to the 40 most frequent groups, and SHALL report how many were left out.

#### Scenario: Tiles change places
- **WHEN** two participants swap tile positions during the recording
- **THEN** the two SHALL never share a letter
- **AND** once every letter is given its person's name, each line SHALL be judged by that person's total evidence

#### Scenario: Different participants in the same position
- **WHEN** two participants are highlighted at different times in the same tile position
- **THEN** they SHALL get different letters

#### Scenario: Label cannot be read
- **WHEN** the name label of a highlighted tile is cut off or shows no text
- **THEN** that frame SHALL count as evidence for nobody

#### Scenario: Scan files are private
- **WHEN** the scan finishes
- **THEN** the picture and the saved scan SHALL be written beside the SRT
- **AND** on systems with POSIX permissions they SHALL be readable and writable only by the user, also when they replace files with wider permissions

#### Scenario: Nothing found
- **WHEN** no highlighted tile with a readable label is found in the whole recording
- **THEN** the command SHALL say so, exit non-zero, and write nothing

### Requirement: Frames that count for a line

Because the highlight lags behind speech, the frames of a line SHALL be those from 0.8 s after its start up to 0.8 s after its end. Frames without a highlight SHALL count towards the total. A frame with two highlighted participants SHALL count for neither.

#### Scenario: Highlight still on the previous speaker
- **WHEN** the previous speaker's tile stays highlighted for the first 0.8 s of a line
- **THEN** those frames SHALL NOT count for that line

#### Scenario: Mostly no highlight
- **WHEN** a line has ten frames, two show one participant highlighted and eight show nobody
- **THEN** that participant SHALL have 20 % of the line's frames

#### Scenario: Two participants highlighted at once
- **WHEN** every frame of a line shows the same two participants highlighted
- **THEN** the line SHALL keep its original label

### Requirement: Name lines only on strong evidence

A line SHALL be named only when one participant is highlighted in at least 70 % of all frames belonging to it and at least two such frames exist. Every other line SHALL keep its original label. The command SHALL report how many lines were named and how many were left.

#### Scenario: Clear speaker
- **WHEN** one participant is highlighted throughout a line and their letter has a name
- **THEN** the line SHALL carry that name

#### Scenario: Highlight changes during a line
- **WHEN** no participant reaches 70 % of the line's frames
- **THEN** the line SHALL keep its original label

#### Scenario: Merged speakers in Meet
- **WHEN** one diarized speaker contains lines of two participants in a Meet recording
- **THEN** each line SHALL be decided by its own evidence, and no name SHALL be spread to the rest

#### Scenario: Line without a speaker label
- **WHEN** a line has no speaker label, such as a sound annotation
- **THEN** it SHALL be left unchanged

#### Scenario: Transcript already has names
- **WHEN** the input SRT carries any label that is not anonymous
- **THEN** the command SHALL refuse before scanning

#### Scenario: Transcript has no speaker labels
- **WHEN** no line of the input SRT carries a speaker label
- **THEN** the command SHALL refuse before scanning

### Requirement: Second check for Teams recordings

Teams does not highlight the recording user, so a highlight alone can point at the previous speaker. In a Teams recording a line SHALL be named only when the same participant also has strong evidence for at least half of the talking time of that line's diarized speaker. That participant SHALL also have at least three times as many seconds of strong evidence with that diarized speaker as with any other.

#### Scenario: The recording user speaks in Teams
- **WHEN** no single participant has strong evidence for half of a diarized speaker's talking time in a Teams recording
- **THEN** none of that speaker's lines SHALL be named

#### Scenario: Merged speakers in Teams
- **WHEN** one diarized speaker contains lines of two participants in a Teams recording and one of them has strong evidence for half of the talking time
- **THEN** only the lines with strong evidence for that participant SHALL be named

#### Scenario: One participant matches two diarized speakers in Teams
- **WHEN** a participant has strong evidence for 85 seconds of one diarized speaker and 55 seconds of another in a Teams recording
- **THEN** neither speaker's lines SHALL be named after that participant

### Requirement: Names are supplied by the user

The second step SHALL take the names as `--names "<scan code>: A=<name>; B=<name>"` and SHALL reuse the saved scan. The scan code SHALL be shown in the picture and SHALL differ between scans.

#### Scenario: Letter without a name
- **WHEN** a letter from the scan is missing from `--names`
- **THEN** its lines SHALL keep their original labels

#### Scenario: One person under two letters
- **WHEN** two letters are given the same name
- **THEN** their evidence SHALL be added together before a line is judged

#### Scenario: Unknown letter or unusable name
- **WHEN** `--names` holds a letter that is not in the scan, the same letter twice, is empty, or holds a name that could not be read back from the SRT as a speaker name, including an anonymous label such as `Speaker 2`
- **THEN** the command SHALL fail naming the entry, and write nothing

#### Scenario: Incomplete or misplaced option
- **WHEN** `--names` has no value, or an option is unknown or belongs to the other step
- **THEN** the command SHALL fail and SHALL NOT start or replace a scan

#### Scenario: Transcript or video changed after the scan
- **WHEN** the SRT, the video or the picture differs from the scan, the scan code belongs to another scan, or either file or the saved scan is missing or unreadable
- **THEN** the command SHALL refuse and ask for a new scan

### Requirement: Existing files are not overwritten

The source SRT SHALL stay byte-identical, and line numbers, times and wording SHALL be preserved in the output. Line breaks inside one subtitle MAY become spaces, as in `label`.

#### Scenario: Default output
- **WHEN** at least one line is named and no output path is given
- **THEN** `<name>.video.srt` SHALL be written beside the source
- **AND** an existing `<name>.named.srt` SHALL be untouched

#### Scenario: Output already exists
- **WHEN** the output file exists
- **THEN** the command SHALL refuse before doing any work and point to `--output`

#### Scenario: No line qualifies
- **WHEN** no line can be named
- **THEN** no output SHALL be written and the command SHALL exit non-zero
