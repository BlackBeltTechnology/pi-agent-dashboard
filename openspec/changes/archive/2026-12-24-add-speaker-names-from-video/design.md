# Design

## Context

`pi-voiceid` (`packages/video-transcription/src/voiceid.ts`) already has the subcommand dispatch, SRT parsing and rendering (`srt-parse.ts`), sibling-media lookup (`media-resolve.ts:18`) and the "never overwrite the source" checks. ffmpeg is resolved through the tool registry, and processes must be started through `packages/shared/src/platform/exec.ts`, which exports a streaming `spawn` (`exec.ts:207`).

A throwaway trial (2026-12-23) ran on six real recordings, three Teams and three Meet, 1920x1080, 47-85 minutes. Unlike the earlier scripts it used no preset tile positions. "Precision" is the share of named lines whose name matches the existing named transcript.

| Recording | Any highlight seen | Highlight in 70 % of the line's frames | With the Teams check (D4) |
|---|---|---|---|
| Teams 1, 3 people | 61.0 % | 79.9 % | 100 %, names 33 % of lines |
| Teams 2, shared screen | 85.7 % | 91.0 % | 99.8 %, names 35 % |
| Teams 3, several people behind one tile | 25.8 % | 39.7 % | names 13 lines, all from the room tile |
| Meet 1, shared screen | 93.4 % | 99.0 %, names 39 % | not used |
| Meet 2, shared screen | 93.2 % | 95.6 %, names 31 % | not used |
| Meet 3, tiles change places | 73.7 % | 78.5 % | not used |

Three limits of these numbers:
- The last column was measured without the "three times as many seconds" rule of D4, which was added after review. It can only reduce the number of named lines.
- The named transcripts were largely produced from the same visual signals, so they measure agreement, not truth. The gate below therefore checks against voices, and task 6 against the video.
- The trial matched each tile *position* to its most frequent name. The real command has no such answer key and must recognise the label (D5). This was proven afterwards, see below.

### Gate result (task 1, 2026-12-24)

The same six recordings, now with label matching (D5) and the full rule of D4. The names were read from the grouped label pictures. The check was the **voice** of each named line, compared with the existing voice library, so it does not depend on the picture. Every disagreement is counted as an error, including unclear ones.

| Recording | Letters | Lines named | Voice confirms |
|---|---|---|---|
| Teams 1 | 8 | 217 (28 %) | 99.1 % |
| Teams 2 | 35, most with under 4 frames | 427 (34 %) | 99.1 % |
| Teams 3 | 13 | 0, room tile left out | - |
| Meet 1 | 9 | 268 (35 %) | 99.3 % |
| Meet 2 | 8 | 214 (29 %) | 98.1 % |
| Meet 3 | 12 | 296 (24 %) | 96.3 % |

- No mixed group was found among the samples viewed, including the worst-matching members of each larger group.
- The low score of Meet 3 in the first table came from errors in its **old transcript**. Of 54 lines longer than 1.5 s where picture and old transcript disagreed and the voice was clear, the voice sided with the picture in all 54.
- Most remaining disagreements are lines under 1.5 s, where the voice itself is unreliable.
- The factor three of D4 rejected no confirmed line.
- Scanning took 2-3 % of the recording's length.

Limits: nobody watched the lines in the video. One person in Teams 1 and the only one named in Teams 2 are not in the voice library; their lines were checked for sounding like one person and not like a known one. Some voices in the library were enrolled from Meet 1 and Meet 2, but none from Meet 3. Task 6 keeps the check by eye and adds unseen recordings.

### Implementation check (tasks 2-4 and 6.3, 2026-12-24)

The finished detectors and label groups ran on 11 recordings, five Teams and six Meet. The right detector fired in 7 to 16 of the 24 sample frames, the other one never. Scanning took 1-5 % of the recording's length.

On the eight with enough reference names, named lines were compared with the old named transcript, and every disagreement of 1.5 s or more with the voice of the lines both agree on. Letters whose reference was mixed were left unnamed. Counting every unclear or shorter disagreement as an error, at least 96 % of the named lines were right in each recording. Nobody watched the lines in the video; task 6.2 still does that.

| Enrolling two people from the `.video.srt` | Lines | Named by the video | Named by `label` afterwards |
|---|---|---|---|
| Meet A | 997 | 202 | 770 |
| Meet B (library dominated, recording used instead) | 1209 | 256 | 1093 |
| Teams A | 351 | 210 | refused: one speaker dominates the library and the recording |

The voice names of this table were not checked for correctness.

## Goals / Non-Goals

**Goals:**
- A wrong name is worse than no name: at least 95 % of named lines are right.
- No preset tile positions, no new dependency, no network access.
- Scanning takes less than a quarter of the recording's length.

**Non-Goals:**
- Naming every line, or merging the video result with the voice result.
- Fixing `label --relabel`, which can rename a person who is named in the transcript but not enrolled.
- Separating several people behind one tile, or people talking at once.
- Reading the labels automatically.

## Decisions

### D1. A `pi-voiceid` subcommand
`frames` shares the SRT and media rules with `label`, and its result feeds `enroll`. A separate binary would duplicate them. The new code lives in its own modules, since `voiceid.ts` is already 788 lines.

### D2. Stream raw frames from ffmpeg
ffprobe gives the displayed size and the length; without ffprobe the command stops and names it. One ffmpeg pass then delivers 2 frames per second as `rgb24` on stdout, scaled to 1280 x H, where H is computed once and passed explicitly. Frame times are counted from the start of the video track that ffprobe reports. Lines spoken before the video starts own frames without a highlight; ffmpeg's own padding is not used, because it repeats the first picture. Recordings with rotated or non-square pixels are refused. If the output is not a whole number of frames, the scan fails instead of drifting. Only one frame is in memory at a time. There is no padding, so the edge of the frame is the edge of the picture. Alternative: extracting JPEG files, as the old scripts did, needs a decoder and gigabytes of temporary files.

The video is the sibling `.mkv`, `.mp4` or `.mov`, or `--video`. The lookup uses the candidate list of `media-resolve.ts`, limited to these three types, with its own error text: `resolveMediaPath` also accepts the extracted `.mp3` and tells users to pass `--audio`. Paths are made absolute, as elsewhere in the package. A missing video track is reported before anything else is tried. The existing check that the media is not shorter than the transcript applies. When the length is unknown, the end of the last line is used.

### D3. One detector per app
- **Teams**: connected violet pixels that form a rectangle (blue dominates, and green exceeds red by at most 15; Meet's ring is light blue and would match otherwise), with the border visible along each side. A side cut off by the frame edge counts as present.
- **Meet**: find tiles as filled rectangles on the dark background, then score the thin light ring on each side. A tile is lit when its score is at least 25 and leads the next tile by at least 20 (the next score is 0 when only one tile is found). Rectangles wider than half the frame are ignored, which excludes the shared screen. The price is that a single large tile is never named.

The Meet sound-wave icon is **not** used. On Meet 1 it stayed on another participant's tile, and naming by it was right for 68.8 % of lines against 93.4 % for the ring.

The app is recognised in a short separate step before the scan: 24 single frames spread over the recording, each reached by seeking before decoding, go through both detectors. The winner must find a highlight in at least 3 frames and in at least three times as many as the other. Otherwise the command stops and asks for `--app meet|teams`. On the six recordings the right detector fired in 6 to 20 of the 24 frames and the other in none.

### D4. Evidence rule
A line owns the frames from 0.8 s after its start up to, but not including, 0.8 s after its end, because the highlight lags behind speech. **All** those frames count, including those without a highlight. A frame where two people are highlighted counts for neither.

A line has *strong evidence* for a person when it owns at least 2 frames and that person is highlighted in at least 70 % of them.

- **Meet**: a line with strong evidence is named.
- **Teams**: the line is named only when the same person also has strong evidence for at least half of the talking time of that line's diarized speaker. Teams does not highlight the recording user's own tile, while the previous speaker's border lingers, so that user's lines look like someone else's. The person must also have at least three times as many seconds of strong evidence with this diarized speaker as with any other one, including speakers that fail the check. Otherwise neither is named: in a two-person call the second one may be the recording user. Seconds are compared, not percentages, because a single short line can reach 100 %. The check costs lines where the transcriber merged several people or split one; they stay anonymous.

One weakness remains: if the transcriber merged the recording user with a participant who dominates the pair, the user's lines can still inherit that participant's lingering border. Task 3 tests the rule for this case, and task 6 measures how often it happens. The gate found no such case.

Names are never spread to a whole diarized speaker: on Meet 1 that dropped precision to 77.9 %.

### D5. Identify people by their label, not by tile position
The strip at the bottom left of each lit tile is cropped, reduced to its bright text pixels and compared with the strips seen so far (background brightness removed, shifted by up to 3 pixels, normalised correlation of at least 0.72). Matching strips share a letter (A-Z, then AA, AB...). A strip without enough text pixels, for example because the frame edge cuts it off, gets no letter: that frame counts as highlighted for nobody. Otherwise empty strips of different people would match each other. If no strip can be read in the whole recording, the scan ends as "nothing found".

Implementation found that this limit alone merges two people with the same family name: the strips still correlate above 0.72 in 41 of 48 rendered pairs of similar names. So each 12-pixel part of the strip that holds text must also correlate by itself (at least 0.5), which left 6 of 48, all differing by one letter. The strip ends at the first wide gap after the name, because the Teams microphone icon moves behind it, and it leaves out the tile's own border.

Mistakes are deliberately one-sided. One person under two letters is harmless **because letters with the same name are merged before D4 is applied**. Two people under one letter gives wrong names, so the match threshold is strict and the picture shows three samples per letter, taken from different times.

The picture shows at most 40 letters, most frequent first. Lines that depend on the rest stay anonymous, and the output states how many letters were left out.

Alternatives: Tesseract was unreliable on these labels, and a cloud vision model would send participants' pictures out. The agent running the skill can already read images.

**Gate:** passed on the six recordings, see Context.

### D6. Two steps with a saved scan
Step one writes `<name>.tiles.png` and `<name>.tiles.json` beside the SRT, where `<name>` is the SRT name without `.srt` (in any letter case). Step two (`--names`) uses the JSON, so the video is not scanned again.

The JSON holds the app, and for every line its total number of frames and the number per letter, so D4 runs in step two after letters are merged. It also holds a hash of the picture, the video path, the existing content-based `recordingId` (`voiceprint.ts:313`) and a hash of the SRT. If the picture, the SRT or the video changed or is gone, or the JSON is missing or unreadable, step two refuses and asks for a new scan. `recordingId` reads only both ends and the size of the file, which is enough to notice a different recording.

The picture also shows a short scan code, and `--names` must start with it (`--names "K7F2: A=Anna Kiss; B=John Smith"`). Letters read from an older picture are therefore refused after a rescan.

Both files are written to a new temporary file with owner-only permissions and renamed, so a rescan never keeps older, wider permissions. On Windows the folder's permissions apply. The PNG is written with Node's `zlib` and a small built-in letter set; ffmpeg's text filter is missing from many builds.

`--names` entries are separated by `;`, since directory names often contain commas. An empty or missing `--names` value, an unknown option, or an option of the other step is an error, never a new scan. The shared argument parser drops such input silently, so `frames` checks its own arguments first. A name is refused when it does not survive being written and read back, or when it reads as an anonymous label such as `Speaker 2`. Unlisted letters stay anonymous. That is also the answer for a meeting-room tile: leave its letter out.

### D7. A separate output file
The result goes to `<name>.video.srt`, not `<name>.named.srt`, which `label` writes and silently overwrites. Step two refuses when its output exists, checks this first, and creates the file exclusively, so nothing can be overwritten, including the source. `--output` selects another path.

Lines without a speaker label (such as `[music]`) are never changed. Before scanning, a transcript that already has names or has no speaker labels at all is refused, as in `label`.

`media-resolve.ts` learns `.video.srt`, so `enroll` finds the recording. For such a file it first looks for media with the literal name: `talk.video.srt` may be the ordinary transcript of `talk.video.mp4`. After writing, `frames` prints the matching `enroll` command with an explicit `--audio`, so an unrelated file with that name cannot be picked up.

### D8. Forgetting a person clears the unnamed data of their recordings (durable)
`enroll` also stores the other speakers of a recording without a name, because the comparison needs several voices. A recording is stored only once (`addRecordingContributions` in `voiceprint.ts`), so the second person enrolled from it is never bound to their name, and `forget --name` misses their data. The same happens when someone is enrolled from a clip of a stored recording.

- Each voiceprint records the `recordingId` of every recording it was enrolled from (new optional field beside `sources`).
- `forget --name` removes the contributions bound to that name, as today, **and every anonymous contribution of those recordings**. Contributions bound to another name, or labelled with one in the transcript, stay.
- It also removes contributions labelled with that name in the transcript, even if the person was never enrolled. When it finds nothing to remove, it fails instead of reporting success.
- A recording with no contributions left is also taken off the list of stored recordings, so it can be enrolled again.
- The recording ids survive `--replace`, which today resets `sources`. A flag tells whether the ids cover every enrollment of the voiceprint. It is false for voiceprints from an older version, also after they are extended. In that case the command removes what it can and says that data from older enrollments may remain, pointing to `forget --recording`.
- That path has to work: `list` shows stored recordings even when no voiceprint is left, and `forget --recording` accepts the shortened id that `list` prints, reports how much it removed, and fails when nothing or more than one recording matches.
- When a transcript has at least one name, `enroll` does not store its anonymous speakers, other than the one being enrolled. They are often the same people as the named ones, and would count as strangers in the check that nobody dominates.
- Enrolling a whole transcript without `--label` is refused when the transcript has any name, because it would mix several people into one voice.

How recordings are stored, counted once and summed does not change.

The cost is that forgetting one person can also remove strangers' unnamed samples, so the shared pool shrinks. That errs on the side of privacy, and below 40 samples the existing fallback applies.

Alternatives:
- Binding every stored voice to a name and a transcript. Two reviewers found double counting, lost names and order-dependent sums as soon as a recording has two transcripts.
- A transcript copy with only the named lines labelled. It does not fix the second person.
- A later change. The user chose to include it.

Limits that remain: if the transcriber merged two people into one speaker and that speaker was enrolled, forgetting the other person cannot separate the voices. A second person enrolled from a recording still counts as a separate voice in the dominance check, as today, and adds nothing to the pool if the first enrollment left them out. If an older version extends a voiceprint after a rollback, those recordings are not recorded.

### D9. A dominated library falls back like a small one
Once the library holds 40 samples and one person has more than 70 % of the duration, or is the only one, `chooseCentering` (`speakerid.ts:188`) refuses to label anything. A first enrollment of two people from one meeting can easily end there. It will use the recording's own reference instead, with the same stricter threshold as for a small library. The notice and the reason shown per speaker (`decideCluster`) name the real cause: today's text says there are too few samples. If the recording is dominated too, it still refuses.

The skill runs `label` on the **original** transcript, never `label --relabel` on the `.video.srt`: there one person appears as both a name and a `Speaker N`, which distorts the recording's own reference.

## Risks / Trade-offs

- **Label matching fails on a look not seen yet** → the picture shows three samples per letter, and unreadable strips count for nobody.
- **Meet or Teams changes its look** → detection finds nothing and the command says so. It does not guess. Colours and thresholds sit in one table per app.
- **Few lines get named** → stated in the output and the skill, with the enroll step that follows.
- **The agent reading the picture sends it to its model provider** → the skill asks first; the user can read the picture and type the names instead.
- **`forget --name` removes more than before** → the command lists how many unnamed samples it removed and from which recordings.
- **`label --relabel` on a `.video.srt` writes `<name>.video.named.srt`, which no longer leads back to the recording** → the skill advises against it; `--audio` still works.
- **Enrolling stores voice data about other people** → stays a separate, explicit command; the skill says to ask first.
- **Dark tiles merge with the Meet background and are missed** → lines stay anonymous.
- **Meet has no second check** → Meet 3 passed the gate by only 1.3 points, so the final check judges each recording separately, and the final check adds two recordings the method has never seen.
- **The six recordings are private** → they and their transcripts never enter the repo. Automated tests use generated frames.
