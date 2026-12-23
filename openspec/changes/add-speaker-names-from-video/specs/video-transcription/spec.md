# Video Transcription

## MODIFIED Requirements

### Requirement: SRT naming contract with speaker identification
The SRT suffixes that transcription produces SHALL match the names the speaker identification feature uses to find the source media. Speaker identification strips `.diarize.video.srt`, `.video.srt`, `.diarize.srt`, `.named.srt` or `.srt` from a transcript name to get its media stem. It then looks for sibling media in the fixed order `.mkv`, `.mp4`, `.mov`, `.m4a`, `.mp3`, which is the same set that discovery transcribes. For a name ending in `.video.srt` it first looks for media whose name matches with only `.srt` removed.

The contract covers only the suffixes speaker identification strips. Any other `TRANSCRIBE_SRT_SUFFIX` override is outside it: transcription still writes the file, but speaker identification derives the wrong stem. It then finds no media, or picks a sibling that happens to match the derived stem.

#### Scenario: Custom suffix does not map back to its media (known limitation)
- **WHEN** `TRANSCRIBE_SRT_SUFFIX=.custom.srt` produced `talk.custom.srt` from `talk.mp4`, and no media named `talk.custom.<ext>` exists
- **THEN** speaker identification strips only `.srt`, derives the stem `talk.custom`
- **AND** finds no sibling media for it

#### Scenario: Custom suffix matches the wrong media (known limitation)
- **WHEN** `talk.custom.srt` was produced from `talk.mp4` with `TRANSCRIBE_SRT_SUFFIX=.custom.srt`, and `talk.custom.mp4` also exists
- **THEN** media resolution for `talk.custom.srt` returns `talk.custom.mp4`, not `talk.mp4`

#### Scenario: AssemblyAI output maps back to its video
- **WHEN** `talk.diarize.srt` was produced from `talk.mp4`, and `talk.m4a` also exists
- **THEN** media resolution for `talk.diarize.srt` returns `talk.mp4`

#### Scenario: Video-named transcript maps back to its recording
- **WHEN** `talk.video.srt` or `talk.diarize.video.srt` stands beside `talk.mp4`, and no `talk.video` or `talk.diarize.video` media exists
- **THEN** media resolution returns `talk.mp4`

#### Scenario: Recording whose own name ends in .video
- **WHEN** `talk.video.srt` stands beside both `talk.video.mp4` and `talk.mp4`
- **THEN** media resolution returns `talk.video.mp4`
