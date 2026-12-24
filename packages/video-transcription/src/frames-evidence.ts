/**
 * Decide which transcript lines the highlighted tiles identify. Pure functions:
 * a wrong name is worse than no name, so everything unclear stays anonymous.
 *
 * See change: add-speaker-names-from-video.
 */
import type { MeetingApp } from "./frames-detect.js";
import { type Cue, normalizeLabel } from "./srt-parse.js";

/** Sampled frames per second of video. */
export const FRAMES_PER_SECOND = 2;
/** The highlight lags behind speech by about this long (milliseconds). */
const LAG_MS = 800;
const MIN_FRAMES = 2;
/** Percent of a line's frames one person needs. */
const MIN_PERCENT = 70;
/** Teams: share of a diarized speaker's talking time one person needs. */
const MIN_SPEAKER_SHARE = 0.5;
/** Teams: lead over the same person's evidence for any other speaker. */
const MIN_SPEAKER_LEAD = 3;
/** Absorbs float error in summed seconds. */
const EPSILON = 1e-6;

/** A line's frames: all of them, and those per letter. */
export interface CueFrames {
  total: number;
  letters: Record<string, number>;
}

/**
 * Count each line's frames. `letters[n]` belongs to the frame `n` half-seconds
 * after `videoStart`; frames outside the video count as showing nobody.
 */
export function countFrames(cues: Cue[], videoStart: number, letters: (string | null)[]): CueFrames[] {
  const step = 1000 / FRAMES_PER_SECOND;
  const origin = Math.round(videoStart * 1000);
  const firstAt = (seconds: number) => Math.ceil((Math.round(seconds * 1000) + LAG_MS - origin) / step);
  return cues.map((c) => {
    const from = Math.max(firstAt(c.start), Math.ceil(-origin / step));
    const to = Math.max(from, firstAt(c.end));
    const counts: Record<string, number> = {};
    for (let n = Math.max(0, from); n < Math.min(to, letters.length); n++) {
      const letter = letters[n];
      if (letter !== null) counts[letter] = (counts[letter] ?? 0) + 1;
    }
    return { total: to - from, letters: counts };
  });
}

/** The person highlighted through most of a line; an unnamed letter stands for itself. */
function strongPerson(frames: CueFrames, personOf: (letter: string) => string): string | undefined {
  if (frames.total < MIN_FRAMES) return undefined;
  const counts = new Map<string, number>();
  for (const [letter, n] of Object.entries(frames.letters)) {
    const person = personOf(letter);
    counts.set(person, (counts.get(person) ?? 0) + n);
  }
  for (const [person, n] of counts) if (n * 100 >= frames.total * MIN_PERCENT) return person;
  return undefined;
}

const seconds = (c: Cue) => Math.max(0, c.end - c.start);

/**
 * Teams does not highlight the recording user, so a highlight may only be the
 * previous speaker's. Accept a person for a diarized speaker when they cover
 * half of that speaker's talking time and three times more than any other's.
 */
function confirmedInTeams(cues: Cue[], strong: (string | undefined)[]): (cue: Cue, person: string) => boolean {
  const talk = new Map<string, number>();
  const evidence = new Map<string, Map<string, number>>();
  cues.forEach((c, i) => {
    if (c.label === undefined) return;
    const speaker = normalizeLabel(c.label);
    talk.set(speaker, (talk.get(speaker) ?? 0) + seconds(c));
    const person = strong[i];
    if (person === undefined) return;
    const bySpeaker = evidence.get(person) ?? new Map<string, number>();
    bySpeaker.set(speaker, (bySpeaker.get(speaker) ?? 0) + seconds(c));
    evidence.set(person, bySpeaker);
  });
  return (cue, person) => {
    const speaker = normalizeLabel(cue.label ?? "");
    const bySpeaker = evidence.get(person) ?? new Map<string, number>();
    const own = bySpeaker.get(speaker) ?? 0;
    const elsewhere = Math.max(0, ...[...bySpeaker].filter(([s]) => s !== speaker).map(([, n]) => n));
    return (
      own + EPSILON >= MIN_SPEAKER_SHARE * (talk.get(speaker) ?? 0) && own + EPSILON >= MIN_SPEAKER_LEAD * elsewhere
    );
  };
}

/** The name of each line, or undefined where the evidence is not strong enough. */
export function judgeCues(
  app: MeetingApp,
  cues: Cue[],
  frames: CueFrames[],
  names: Map<string, string>,
): (string | undefined)[] {
  const named = new Set(names.values());
  // A letter without a name must not collide with a person called, say, "B".
  const strong = frames.map((f) => strongPerson(f, (letter) => names.get(letter) ?? `letter:${letter}`));
  const confirmed = app === "teams" ? confirmedInTeams(cues, strong) : () => true;
  return cues.map((c, i) => {
    const person = strong[i];
    if (c.label === undefined || person === undefined || !named.has(person)) return undefined;
    return confirmed(c, person) ? person : undefined;
  });
}
