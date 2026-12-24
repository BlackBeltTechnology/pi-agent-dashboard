---
name: speaker-names-from-video
description: "Put participant names on a diarized Google Meet or Microsoft Teams transcript by reading which tile the video highlights; local, no voice enrollment needed. Triggers \"who is speaking in this Meet recording\", \"name the speakers from the video\", \"the Teams transcript only says Speaker 1\", \"label the meeting recording with real names\". Backed by pi-voiceid frames."
---

# Speaker names from the video

Meet and Teams highlight the tile of whoever is speaking, and the tile shows the
person's name. `pi-voiceid frames` finds the highlighted tile in every half
second of the video and names only the transcript lines it is sure about.

It needs the video (`.mkv`, `.mp4` or `.mov`), a diarized SRT with anonymous
labels (`pi-transcribe` makes one), `ffmpeg` and `ffprobe`. The scan runs on this
machine and sends nothing anywhere.

## Procedure

### 1. Scan

```bash
pi-voiceid frames --srt talk.srt
```

The video is the sibling of the SRT; `--video <path>` names another one. If the
command cannot tell the app, add `--app meet` or `--app teams`.

It writes two private files beside the SRT: `talk.tiles.png`, a picture with one
letter per name label and up to three samples each, and `talk.tiles.json`, the
saved scan.

### 2. Read the names — ask first

**Reading the picture with a cloud model sends the participants' names, and parts
of their video, to the model provider. Ask the user before you open it.** If they
do not want that, give them the path and let them type the names.

Then read the scan code and the name of each letter from the picture.

- The same person may have several letters. Give each the same name, spelled the
  same way: their evidence is added up.
- Leave out letters you cannot read, and rare ones that do not matter.
- Leave out a **meeting room** tile with several people behind it. The tile only
  shows that somebody in the room spoke.

### 3. Name the lines

```bash
pi-voiceid frames --srt talk.srt --names "K7F2: A=Anna Kiss; B=John Smith"
```

This writes `talk.video.srt`; the source stays as it is. An existing output is
never replaced: use `--output <path>`. If the SRT, the video or the picture
changed since, the command asks for a new scan. A new scan replaces the picture and
has a new scan code, so read the letters again.

### 4. Check three lines

Pick three named lines of different people, and compare each with the video at
that time. Tell the user the result. If one is wrong, do not go on to enrollment.

### 5. Offer to name the rest by voice

Often only a quarter to a third of the lines get a name, and in some Teams
recordings none; the rest stay `Speaker N` on purpose. The enrolled voices of the named people can name most of the rest.

**Enrolling stores biometric-derived data about these people. Ask the user
first.** Then run the `enroll` commands that step 3 printed, and label the
**original** transcript:

```bash
pi-voiceid enroll --name="Anna Kiss" --label="Anna Kiss" --srt=talk.video.srt --audio=talk.mp4
pi-voiceid label --srt talk.srt --dry-run
pi-voiceid label --srt talk.srt        # writes talk.named.srt
```

Do **not** run `label --relabel` on `talk.video.srt`. There, one person appears
both under a name and as `Speaker N`, which distorts the comparison.

See the [speaker-id skill](../speaker-id/SKILL.md) for enrollment, thresholds and
`forget`.

## Limits

- **Teams never highlights the person who recorded the meeting**, and the border of
  the previous speaker lingers. A second check keeps most of the recorder's lines
  anonymous, but they can still get the name of somebody who talks right before
  them. If you know who recorded, check a few lines around their turns.
- Teams lines are named only when the same person also covers at least half of that
  speaker's talking time, so a speaker the transcriber merged from several people
  often stays anonymous.
- A label that Meet or Teams itself cuts off ("Alexander Wi…") may stand for two
  people.
- Two people whose labels differ in a single letter may end up under one letter.
  Compare the three samples.
- Meet on a single tile wider than half the picture is never named.
- People talking at once are not separated, and neither are several people in one
  room.
- If Meet or Teams changes its look, the scan finds nothing and says so.
