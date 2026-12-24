# Proposal

## Why

`pi-transcribe` separates speakers but leaves them as `Speaker 1`, `Speaker 2`. `pi-voiceid` can name them, but only people whose voice is already enrolled, so the first meeting with new people has to be named by hand. A recorded Google Meet or Microsoft Teams call already shows the answer: the tile of the person speaking is highlighted and carries their name. Today that evidence is read with one-off scripts written per meeting, each with hard-coded tile positions.

## What Changes

- New command `pi-voiceid frames`: finds the highlighted tile in a Meet or Teams recording and names the matching subtitle lines.
- It runs in two steps. The first scans the video and writes one picture of the name labels it saw, lettered A, B, C. The second takes `--names "K7F2: A=Anna Kiss; B=John Smith"` (K7F2 is a code shown in the picture) and writes `<name>.video.srt`. The person, or the agent looking at the picture, reads the names; the command itself sends nothing off the machine.
- A line is named only on strong evidence. Everything else keeps its `Speaker N` label, so the result is usually **partial**: 24-35 % of lines in five of six trial recordings, and none in the sixth, where several people shared one tile (see design.md). Its main use is to enroll the voices of new people from it; `pi-voiceid label` can then name the original transcript by voice. The two results stay separate files.
- First version covers the grid view and the tile column beside a shared screen. Meeting-room tiles, spotlight view, other meeting apps and recordings without the meeting window are out of scope.
- `pi-voiceid forget --name` also removes the unnamed voice data stored from that person's recordings. Today the second person enrolled from one recording stays unnamed in the shared pool, so forgetting them leaves data behind. This bug exists already; the new workflow would hit it every time.
- `pi-voiceid enroll` no longer stores the unnamed rest of a partly named transcript.
- `pi-voiceid label` no longer gives up when one person dominates the voice library. It uses the recording itself as reference, as it already does for a small library.
- New skill `speaker-names-from-video` describing the workflow: scan, read the picture, name, spot-check, enroll.

Out of scope: merging the video and voice results into one file, writing meeting minutes, Word/PDF output, name-order and nickname rules, and automatic text recognition of the labels.

## Capabilities

### New Capabilities
- `speaker-names-from-video`: naming subtitle lines from the highlighted participant tile of a meeting recording.

### Modified Capabilities
- `speaker-id-enrollment`: erasure by name, enrolling from partly named transcripts, and the fallback when the library is dominated by one person.
- `video-transcription`: the suffixes that lead from a transcript back to its recording.

## Impact

- Code: `packages/video-transcription/src/` (new modules, a new subcommand and the enroll change in `voiceid.ts`, `voiceprint.ts`, `speakerid.ts`, `media-resolve.ts`), and that package's `package.json` (skill entry) and `README.md`.
- Dependencies: none added. Uses the ffmpeg and ffprobe the package already resolves.
- Compatibility: each voiceprint gains one optional field; older libraries load unchanged. `forget --name` now removes more, so the shared pool can shrink. For people enrolled by an older version the recordings are not known, and the command says so. Rollback is reverting the change: older versions ignore the new field.
- Privacy: the label picture contains participants' names and possibly parts of their video. It is written beside the recording and is never uploaded by the command. An agent that reads it sends it to its model provider, so the skill asks first.
- Docs: packages/docs-site/src/content/docs/tools/bundled-tools.mdx
- Docs: catalog

## Discipline Skills

- `performance-optimization`: every frame of an hour-long video is decoded and scanned.
- `security-hardening`: names from the command line are written into a file, and pictures of participants are stored.
- `review-code`: before commit.
