# Test Plan — add-speaker-names-from-video

Stage: design   Generated: 2026-12-24

All automated rows use generated frames, fake runners or synthetic embeddings. No real meeting data.

## Scenarios

### Edge-case

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| E1 | Detect the highlighted participant | EP | L1 | automated | generated 1280x720 Teams grid of four tiles, tile 3 with a violet border | detect the frame | exactly one lit tile, its edges within 3 px of tile 3 |
| E2 | Detect the highlighted participant | BVA | L1 | automated | Teams tile whose bottom border lies 4 px below the frame | detect the frame | that tile is lit |
| E3 | Detect the highlighted participant | BVA | L1 | automated | the E2 layout in a 1280x800 frame, cut at y=799 | detect the frame | that tile is lit |
| E4 | Detect the highlighted participant | EP | L1 | automated | Meet frame: shared screen 920 px wide with a light border, three tiles beside it, tile 2 with the ring | detect the frame | only tile 2 is lit; the shared screen is not reported |
| E5 | Detect the highlighted participant | decision-table | L1 | automated | Meet frame: tile 1 has only the sound-wave icon, tile 2 has the ring | detect the frame | only tile 2 is lit |
| E6 | Detect the highlighted participant | BVA | L1 | automated | Meet frame with one tile only, 400 px wide, with the ring | detect the frame | that tile is lit |
| E7 | Detect the highlighted participant | EP | L1 | automated | Meet and Teams frames without any highlight | detect each frame | no lit tile in either |
| E8 | Detect the highlighted participant | BVA | L1 | automated | 24 sample frames: Teams detector finds 3 and Meet 1; then 3 and 2; then 2 and 0 | recognise the app | `teams` for the first; the other two fail with a message containing `--app` |
| E9 | Detect the highlighted participant | BVA | L1 | automated | video track starting at 10 s, first picture shows A highlighted; line 1 at 2-6 s, line 2 at 12-16 s | build line evidence | line 1 has 8 frames and 0 for A; line 2 has frames for A |
| E10 | Detect the highlighted participant | EP | L1 | automated | recording path `--clip.mp4`, given as `--video=--clip.mp4` | start the scan with a fake runner | ffprobe and ffmpeg receive the absolute path |
| E11 | Recognise a participant by the name label | state-transition | L1 | automated | labels `Anna` and `John`, positions swapped after frame 10 | group the labels | two letters; every frame of a person has the same letter |
| E12 | Recognise a participant by the name label | EP | L1 | automated | `Anna` in tile 1 for 10 frames, then `John` in tile 1 for 10 frames | group the labels | two different letters |
| E13 | Recognise a participant by the name label | BVA | L1 | automated | two lit tiles of different people, both with an empty label strip | group the labels | no letter for either frame |
| E14 | Recognise a participant by the name label | BVA | L1 | automated | 27 different labels; then 41 | group the labels and draw the picture | letter 27 is `AA`; with 41 the picture holds 40 and 1 is reported as left out |
| E15 | Name lines only on strong evidence | BVA | L1 | automated | lines with 10 frames of which 6, 7 and 8 show A | judge the lines (Meet) | not named, named, named |
| E16 | Name lines only on strong evidence | BVA | L1 | automated | lines owning 1 and 2 frames, all showing A | judge the lines (Meet) | not named, named |
| E17 | Frames that count for a line | BVA | L1 | automated | line 10.0-12.0 s; frames at 10.5, 11.0, 12.5 and 13.0 s | assign frames | 11.0 and 12.5 belong to it; 10.5 and 13.0 do not |
| E18 | Frames that count for a line | EP | L1 | automated | 10 frames: 2 show A, 8 show nobody | judge the line (Meet) | A has 20 %, not named |
| E19 | Frames that count for a line | decision-table | L1 | automated | 10 frames, all showing A and B together | judge the line (Meet) | not named |
| E20 | Name lines only on strong evidence | decision-table | L1 | automated | 10 frames: 4 show letter A, 4 show letter C; both letters named `Anna` | judge the line (Meet) | named `Anna` |
| E21 | Second check for Teams recordings | BVA | L1 | automated | Teams, one diarized speaker with 100 s; A has strong evidence for 49 s; then for 50 s | judge the lines | no line named; then the strong lines named |
| E22 | Second check for Teams recordings | BVA | L1 | automated | Teams, A has strong evidence for 90 of 100 s of speaker 1, and for 31 of 40 s of speaker 2; then for 30 of 40 s | judge the lines | neither speaker named; then only speaker 1's strong lines |
| E23 | Second check for Teams recordings | decision-table | L1 | automated | Teams, A: 45 of 100 s of speaker 1 and 20 of 30 s of speaker 2 | judge the lines | no line named |
| E24 | Name lines only on strong evidence | decision-table | L1 | automated | one diarized speaker with strong lines of A (60 s) and B (40 s), as Meet and as Teams | judge the lines | Meet: both named by line; Teams: only A's lines |
| E25 | Name lines only on strong evidence | EP | L1 | automated | transcript with a `[music]` line during which A is highlighted | write the output | the `[music]` line is unchanged |
| E26 | Name lines only on strong evidence | EP | L1 | automated | transcripts with a `[Anna]` label, and with no labels at all | run step one | exit code 1 for both; ffmpeg is not started |
| E27 | Names are supplied by the user | decision-table | L1 | automated | `--names` with letter Z not in the scan; letter A twice; `A=`; `A=Speaker 2`; `A=anna`; `A=Anna [Ext]`; a 41 character name | run step two | exit code 1 each time, message names the entry, no output file |
| E28 | Names are supplied by the user | EP | L1 | automated | `--names "K7F2: A=Kiss, Anna; B=John Smith"` for scan K7F2 | run step two | A's lines carry `[Kiss, Anna]`, B's carry `[John Smith]` |
| E29 | Names are supplied by the user | decision-table | L1 | automated | `--names` as last argument; `--names --output x.srt`; `--name "A=Anna"`; `--video` in step two | run `frames` with an existing scan | exit code 1 each time; both scan files are byte-identical |
| E30 | Names are supplied by the user | EP | L1 | automated | letters A and B in the scan, only A given a name | run step two | B's lines keep `Speaker N`; the summary states named and unnamed counts |
| E31 | Existing files are not overwritten | decision-table | L1 | automated | `talk.named.srt` and `talk.video.srt` exist | run step two without `--output`, then with `--output other.srt` | first: exit code 1 pointing to `--output`, both files unchanged; second: `other.srt` written |
| E32 | Existing files are not overwritten | EP | L1 | automated | `Talk.SRT` with 3 lines, one named | run step two | `Talk.video.srt` has the same numbers, times and wording; the source is byte-identical; the printed `enroll` command contains `--audio` |
| E33 | Existing files are not overwritten | EP | L1 | automated | a scan in which no line reaches 70 % | run step two | exit code 1, no output file |
| E34 | Enrolling from a partly named transcript | decision-table | L1 | automated | transcript with `Anna`, `John`, `Speaker 1` | enroll `Anna`; in a fresh library enroll `Speaker 1` as `Carol` | first: contributions for Anna and John only; second: Carol, Anna and John |
| E35 | Enrolling from a partly named transcript | EP | L1 | automated | transcript with `Anna` and `Speaker 1`, no `--label` | enroll as `Anna` | exit code 1, both labels listed, library unchanged |
| E36 | Enrolling from a partly named transcript | EP | L1 | automated | transcript with `Speaker 1`, `2`, `3` | enroll `Speaker 1` as `Anna` | three contributions, two of them without a name |
| E37 | Erasure of stored biometric-derived data | state-transition | L1 | automated | Anna enrolled from `talk.srt`, John from `talk.video.srt` of the same recording | forget John | only Anna's contribution of that recording remains |
| E38 | Erasure of stored biometric-derived data | state-transition | L1 | automated | Anna enrolled from `talk.srt`, John from a clip of the same recording | forget John | no anonymous contribution of that recording remains |
| E39 | Erasure of stored biometric-derived data | state-transition | L1 | automated | John enrolled from R1 as the second person, then from R2 with `--replace` | forget John | no anonymous contribution of R1 or R2 remains |
| E40 | Erasure of stored biometric-derived data | state-transition | L1 | automated | library file from the current release with John enrolled from R1; then John extended from R2 | load it and forget John | loads without error; the report says older data may remain and names `forget --recording` |
| E41 | Erasure of stored biometric-derived data | decision-table | L1 | automated | only Anna enrolled from a transcript that also names `John` | forget John; then forget `Nobody` | John's contribution is gone and Anna's remains; the second exits with code 1 |
| E42 | Erasure of stored biometric-derived data | state-transition | L1 | automated | Anna is the only person enrolled from R1; she is forgotten | enroll Anna from R1 again | the cohort count is the same as after the first enrollment |
| E43 | Erasure of stored biometric-derived data | EP | L1 | automated | library with contributions but no voiceprint | list, then forget the recording by the printed id; then by an unknown id | the recording is listed and then removed with a count; the unknown id exits with code 1 |
| E44 | Channel-compensated scoring | decision-table | L1 | automated | cohort of 40 with one speaker at 71 %; cohort of 40 with one speaker only; each with a mixed and with a dominated recording | choose the reference | mixed: the recording is used, threshold raised once, reason names dominance; dominated: cannot compensate |
| E45 | SRT naming contract with speaker identification | decision-table | L1 | automated | `talk.video.srt` and `talk.diarize.video.srt` beside `talk.mp4`; then `talk.video.mp4` added | resolve the media | `talk.mp4` for both; then `talk.video.mp4` for `talk.video.srt` |

### Performance

| id | requirement | technique | level | disposition | workload | trigger | metric + threshold |
|----|----|----|----|----|----|----|----|
| P1 | Detect the highlighted participant | threshold | L1 | automated | 40 generated 1280x720 frames per app | run the detector on all of them | under 5 s in total per app (8 frames per second are needed for a quarter of real time) |
| M2 | Detect the highlighted participant | load, real data | — | manual-only | the eight real recordings on the developer's machine | run both steps | scan time below 25 % of each recording's length |

### Frontend-quirk

None. The change has no user interface.

### Error-handling

| id | requirement | technique | level | disposition | fault | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| X1 | Detect the highlighted participant | fault-injection (abort) | L1 | automated | ffmpeg output ends in the middle of a frame | read the stream | the scan rejects with an error; no scan files exist |
| X2 | Detect the highlighted participant | fault-injection (abort) | L1 | automated | ffmpeg exits with code 1 after 10 frames | read the stream | the error contains ffmpeg's last error line; no scan files exist |
| X3 | Detect the highlighted participant | fault-injection (abort) | L1 | automated | ffprobe cannot be found | run `frames --srt talk.srt --app meet` | exit code 1, message names `ffprobe` |
| X4 | Detect the highlighted participant | EP | L1 | automated | media file without a video track, with and without `--app` | run `frames` | exit code 1 both times, message says a video is needed, no mention of `--app` |
| X5 | Detect the highlighted participant | EP | L1 | automated | ffprobe reports a 90 degree rotation; then non-square pixels | run `frames` | exit code 1 with the reason; ffmpeg is not started |
| X6 | Names are supplied by the user | state-transition | L1 | automated | after a scan: SRT edited; video replaced; video deleted; picture replaced; JSON deleted; JSON cut in half; code of the previous scan | run step two for each | exit code 1 each time, message asks for a new scan, no output file |
| X7 | Recognise a participant by the name label | EP | L1 | automated | existing scan files with mode 0644 | scan again on a POSIX system | both files have mode 0600 |
| X8 | Recognise a participant by the name label | EP | L1 | automated | recording without a highlight; then with highlights whose labels are all empty | run step one | exit code 1, says nothing was found, no scan files |

### Judged by a person

| id | requirement | technique | level | disposition | input | trigger | expected observable |
|----|----|----|----|----|----|----|----|
| M1 | Name lines only on strong evidence | visual/subjective | — | manual-only | the eight real recordings, private and not in the repo | a person compares up to 100 random named lines per recording with the video | at least 95 % right in each recording |

## Coverage summary

- Requirements covered: 11/11
- Scenarios by class: edge 45 · perf 2 · frontend 0 · error 8 · judged by a person 1
- Scenarios by level: L1 54 · L2 0 · L3 0
- Scenarios by disposition: automated 54 · manual-only 2

## New infra needed

- None. Frames are drawn by a small helper inside the test folder.
