import type { KeyName, SolfaNote } from './types';

/** Semitones above doh for d r m f s l t. */
export const MAJOR_STEPS = [0, 2, 4, 5, 7, 9, 11] as const;
const LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'] as const;
const LETTER_PC = [0, 2, 4, 5, 7, 9, 11] as const;
const SYLLABLES = ['d', 'r', 'm', 'f', 's', 'l', 't'] as const;

export interface KeyInfo {
  name: KeyName;
  letterIndex: number;
  /** Pitch class of doh, 0 = C. */
  pc: number;
  /** Number of sharps (+) or flats (-) in the signature. */
  fifths: number;
  /** Display name with real accidental glyphs: "E♭". */
  label: string;
}

const KEY_TABLE: Record<KeyName, Omit<KeyInfo, 'name' | 'label'>> = {
  C: { letterIndex: 0, pc: 0, fifths: 0 },
  G: { letterIndex: 4, pc: 7, fifths: 1 },
  D: { letterIndex: 1, pc: 2, fifths: 2 },
  A: { letterIndex: 5, pc: 9, fifths: 3 },
  E: { letterIndex: 2, pc: 4, fifths: 4 },
  B: { letterIndex: 6, pc: 11, fifths: 5 },
  'F#': { letterIndex: 3, pc: 6, fifths: 6 },
  'C#': { letterIndex: 0, pc: 1, fifths: 7 },
  F: { letterIndex: 3, pc: 5, fifths: -1 },
  Bb: { letterIndex: 6, pc: 10, fifths: -2 },
  Eb: { letterIndex: 2, pc: 3, fifths: -3 },
  Ab: { letterIndex: 5, pc: 8, fifths: -4 },
  Db: { letterIndex: 1, pc: 1, fifths: -5 },
  Gb: { letterIndex: 4, pc: 6, fifths: -6 },
  Cb: { letterIndex: 0, pc: 11, fifths: -7 },
};

export function keyInfo(name: KeyName): KeyInfo {
  const k = KEY_TABLE[name];
  return { name, ...k, label: name.replace('b', '♭').replace('#', '♯') };
}

/**
 * MIDI number of the unmarked doh, following the Curwen convention: for keys
 * C up to F the doh sits just above middle C; from F♯ upward it sits below.
 * That keeps every key's written range roughly where singers expect it.
 */
export function unmarkedDohMidi(key: KeyName): number {
  const { pc } = keyInfo(key);
  return pc <= 5 ? 60 + pc : 48 + pc;
}

export function solfaToMidi(note: SolfaNote, key: KeyName, octaveShift: number): number {
  return (
    unmarkedDohMidi(key) +
    MAJOR_STEPS[note.degree] +
    note.alter +
    12 * (note.octave + octaveShift)
  );
}

/** Key-signature accidental for each letter (index into LETTERS). */
function signatureAlters(fifths: number): number[] {
  const alters = [0, 0, 0, 0, 0, 0, 0];
  const sharpOrder = [3, 0, 4, 1, 5, 2, 6]; // F C G D A E B
  const flatOrder = [6, 2, 5, 1, 4, 0, 3]; // B E A D G C F
  if (fifths > 0) for (let i = 0; i < fifths; i++) alters[sharpOrder[i]] = 1;
  if (fifths < 0) for (let i = 0; i < -fifths; i++) alters[flatOrder[i]] = -1;
  return alters;
}

export interface Spelling {
  /** 0..6 index into C D E F G A B */
  letterIndex: number;
  letter: (typeof LETTERS)[number];
  /** Actual accidental of the spelled note in semitones (-2..2). */
  accidental: number;
  /** Scientific octave of the spelled letter (C4 = middle C). */
  octave: number;
  /** Whether the key signature already provides this accidental. */
  inSignature: boolean;
}

/**
 * Spell a sol-fa note on the staff. The letter comes from the scale degree
 * (so `fe` in C is F♯, never G♭, and `ta` is B♭, never A♯), which is what a
 * copyist would write.
 */
export function spell(note: SolfaNote, key: KeyName, midi: number): Spelling {
  const k = keyInfo(key);
  const letterIndex = (k.letterIndex + note.degree) % 7;
  const naturalPc = LETTER_PC[letterIndex];
  let accidental = (((midi % 12) - naturalPc) % 12 + 12) % 12;
  if (accidental > 6) accidental -= 12;
  const octave = Math.floor((midi - accidental) / 12) - 1;
  const sig = signatureAlters(k.fifths)[letterIndex];
  return {
    letterIndex,
    letter: LETTERS[letterIndex],
    accidental,
    octave,
    inSignature: sig === accidental,
  };
}

export function signatureFor(key: KeyName): number[] {
  return signatureAlters(keyInfo(key).fifths);
}

export function midiName(midi: number): string {
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  return `${names[((midi % 12) + 12) % 12]}${Math.floor(midi / 12) - 1}`;
}

/** Render a sol-fa note back to text: degree + alteration + octave marks. */
export function formatSolfa(note: SolfaNote): string {
  const marks = note.octave > 0 ? "'".repeat(note.octave) : ','.repeat(-note.octave);
  return note.syllable + marks;
}

export { SYLLABLES, LETTERS };
