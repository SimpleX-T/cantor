/**
 * Cantor core model.
 *
 * Time is measured in integer ticks. One sol-fa beat (one `:` cell) is
 * TICKS_PER_BEAT ticks, which is divisible by 2, 3 and 4 so halves (`.`),
 * thirds (triplets) and quarters (`,`) are all exact integers.
 */
export const TICKS_PER_BEAT = 48;

export type Clef = 'treble' | 'treble-8' | 'bass';

export interface Part {
  id: string;
  /** Full name: "Soprano". */
  name: string;
  /** Row label on the sol-fa grid: "S". */
  short: string;
  clef: Clef;
  /**
   * Octaves to add to the written sol-fa when it sounds. Many choral
   * writers notate tenor and bass an octave above where they sound, so
   * those parts default to -1.
   */
  octaveShift: number;
  /** Comfortable sounding range (MIDI), used for range warnings. */
  range: [number, number];
  /** General MIDI soundfont name used for playback. */
  instrument: string;
  /** One sol-fa string per bar, e.g. "d' :- :m' :m'". Empty = whole-bar rest. */
  bars: string[];
  /** One lyric string per bar, syllables separated by spaces. */
  lyrics: string[];
}

export interface Score {
  version: 1;
  /** Stable unique identifier for this composition. */
  id: string;
  /** URL-friendly slug derived from title + short id, e.g. "evening-hymn-a3f9c2". */
  slug: string;
  title: string;
  composer: string;
  /** Key the doh sits on, e.g. "C", "Eb", "F#". */
  key: KeyName;
  beatsPerBar: number;
  /** 4 = crotchet beats, 8 = quaver beats (compound time). */
  beatUnit: 4 | 8;
  /** Sol-fa beats per minute. */
  tempo: number;
  /** Optional text above each bar (rehearsal marks, "Refrain", "②"). */
  annotations: string[];
  parts: Part[];
}

export const KEY_NAMES = [
  'C', 'G', 'D', 'A', 'E', 'B', 'F#', 'C#',
  'F', 'Bb', 'Eb', 'Ab', 'Db', 'Gb', 'Cb',
] as const;
export type KeyName = (typeof KEY_NAMES)[number];

/** A single sol-fa pitch as written. */
export interface SolfaNote {
  /** 0 = d, 1 = r, ... 6 = t */
  degree: number;
  /** Chromatic alteration in semitones: de = +1, ta = -1. */
  alter: number;
  /** Octave marks: d' = +1, d, = -1. */
  octave: number;
  /** The syllable as typed, normalised ("fe", "t"). */
  syllable: string;
}

/** One rhythmic slot inside a bar after parsing. */
export interface Slot {
  /** Tick offset from the start of the bar. */
  start: number;
  dur: number;
  kind: 'note' | 'hold' | 'rest';
  note?: SolfaNote;
  /** Character range in the source bar string, for error highlighting. */
  from: number;
  to: number;
}

export interface Diagnostic {
  severity: 'error' | 'warning' | 'info';
  message: string;
  partIndex?: number;
  bar?: number;
  /** Tick within the bar, when the problem is at a point in time. */
  tick?: number;
  from?: number;
  to?: number;
  /** Stable machine-readable code, e.g. "parallel-fifths". */
  code: string;
}

export interface ParsedBar {
  slots: Slot[];
  /** Number of beats written in the bar. 0 for an empty cell. */
  beats: number;
  empty: boolean;
  errors: Diagnostic[];
}

export interface Lyric {
  text: string;
  /** Syllable continues into the next one ("mer-"). */
  hyphen: boolean;
}

/** A sounding note or rest on a part's timeline, after holds are resolved. */
export interface TimelineEvent {
  kind: 'note' | 'rest';
  /** Absolute tick from the start of the piece. */
  start: number;
  dur: number;
  bar: number;
  midi?: number;
  note?: SolfaNote;
  lyric?: Lyric;
  /** The note continues a melisma (lyric "_"). */
  melisma?: boolean;
}

export interface PartTimeline {
  partIndex: number;
  events: TimelineEvent[];
}
