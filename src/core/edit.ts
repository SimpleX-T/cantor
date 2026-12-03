import { parseBar } from './parse';
import { formatSolfa, MAJOR_STEPS, solfaToMidi } from './pitch';
import { TICKS_PER_BEAT as T } from './types';
import type { KeyName, Part, SolfaNote } from './types';

/**
 * Structured editing.
 *
 * Bars are still *stored* as sol-fa text (so the parser, exports, text mode
 * and tests stay the single source of truth), but the editor never asks the
 * user to type that text. It edits this model — fixed beat slots holding
 * tokens — and serialises back. Every edit is a pure function here.
 */

export type Tok =
  | { kind: 'note'; note: SolfaNote; dur: number }
  | { kind: 'hold'; dur: number }
  | { kind: 'rest'; dur: number };

export type BarModel = Tok[][]; // [beat][token]

/** A token without its length (the slot keeps its length when edited). */
export type TokInput = { kind: 'note'; note: SolfaNote } | { kind: 'hold' } | { kind: 'rest' };

export interface TokRef {
  beat: number;
  idx: number;
}

/** Ways a beat can be divided, as tick lengths. */
export const DIVISIONS = {
  whole: [T],
  half: [T / 2, T / 2],
  third: [T / 3, T / 3, T / 3],
  quarter: [T / 4, T / 4, T / 4, T / 4],
  dotted: [(3 * T) / 4, T / 4],
} as const;
export type Division = keyof typeof DIVISIONS;

/* ---------- text <-> model ---------- */

export function barToModel(src: string, beatsPerBar: number): BarModel {
  const parsed = parseBar(src, beatsPerBar);
  const beats: BarModel = Array.from({ length: beatsPerBar }, () => []);
  for (const s of parsed.slots) {
    // An empty bar parses as one long rest: spread it over the beats.
    if (s.dur > T && s.kind === 'rest') {
      for (let t = s.start; t < s.start + s.dur; t += T) beats[Math.floor(t / T)]?.push({ kind: 'rest', dur: T });
      continue;
    }
    const b = Math.floor(s.start / T);
    if (!beats[b]) continue;
    if (s.kind === 'note' && s.note) beats[b].push({ kind: 'note', note: s.note, dur: s.dur });
    else beats[b].push({ kind: s.kind === 'hold' ? 'hold' : 'rest', dur: s.dur } as Tok);
  }
  for (const beat of beats) if (!beat.length) beat.push({ kind: 'rest', dur: T });
  return beats;
}

const tokText = (t: Tok) => (t.kind === 'note' ? formatSolfa(t.note) : t.kind === 'hold' ? '-' : '');

function separators(durs: number[]): string[] | null {
  const key = durs.join(',');
  const q = T / 4;
  const h = T / 2;
  const table: Record<string, string[]> = {
    [`${T}`]: [],
    [`${h},${h}`]: ['.'],
    [`${T / 3},${T / 3},${T / 3}`]: ['.', '.'],
    [`${q},${q},${q},${q}`]: ['.', '.', '.'],
    [`${3 * q},${q}`]: ['.,'],
    [`${h},${q},${q}`]: ['.', ','],
    [`${q},${q},${h}`]: [',', '.'],
  };
  return table[key] ?? null;
}

function beatToText(beat: Tok[]): string {
  const seps = separators(beat.map((t) => t.dur)) ?? [];
  let out = tokText(beat[0]);
  for (let i = 1; i < beat.length; i++) {
    const sep = seps[i - 1] ?? '.';
    // "s," followed by a quarter-beat comma would read as "s,," (two octaves
    // down); a space keeps the octave mark and the separator apart.
    if (sep === ',' && out.endsWith(',')) out += ' ';
    out += sep + tokText(beat[i]);
  }
  return out;
}

export function modelToBar(m: BarModel): string {
  if (m.every((beat) => beat.every((t) => t.kind === 'rest'))) return '';
  return m.map(beatToText).map((b, i) => (i === 0 ? b : ':' + b)).join(' ');
}

/* ---------- addressing ---------- */

export function flatRefs(m: BarModel): TokRef[] {
  return m.flatMap((beat, b) => beat.map((_, idx) => ({ beat: b, idx })));
}

export function tokStart(m: BarModel, r: TokRef): number {
  let t = r.beat * T;
  for (let i = 0; i < r.idx; i++) t += m[r.beat][i].dur;
  return t;
}

/** The token covering a tick offset inside the bar. */
export function refAt(m: BarModel, tick: number): TokRef {
  const b = Math.min(m.length - 1, Math.max(0, Math.floor(tick / T)));
  let t = b * T;
  for (let i = 0; i < m[b].length; i++) {
    if (tick < t + m[b][i].dur) return { beat: b, idx: i };
    t += m[b][i].dur;
  }
  return { beat: b, idx: m[b].length - 1 };
}

/** Index of each note among the bar's note onsets (for lyric lookup). */
export function onsetIndex(m: BarModel, r: TokRef): number {
  let n = -1;
  for (const ref of flatRefs(m)) {
    if (m[ref.beat][ref.idx].kind === 'note') n++;
    if (ref.beat === r.beat && ref.idx === r.idx) return m[r.beat][r.idx].kind === 'note' ? n : -1;
  }
  return -1;
}

const clone = (m: BarModel): BarModel => m.map((beat) => beat.map((t) => ({ ...t }) as Tok));

/* ---------- token edits ---------- */

export function setTok(m: BarModel, r: TokRef, tok: TokInput): BarModel {
  const out = clone(m);
  const cur = out[r.beat]?.[r.idx];
  if (!cur) return m;
  out[r.beat][r.idx] = { ...tok, dur: cur.dur } as Tok;
  return out;
}

const SYLLABLE: Record<string, string> = {
  '0:0': 'd', '1:0': 'r', '2:0': 'm', '3:0': 'f', '4:0': 's', '5:0': 'l', '6:0': 't',
  '0:1': 'de', '1:1': 're', '3:1': 'fe', '4:1': 'se', '5:1': 'le',
  '1:-1': 'ra', '2:-1': 'ma', '5:-1': 'lo', '6:-1': 'ta',
};

/** Curwen name for a degree + alteration, or null if there isn't one (e.g. raised m). */
export function syllableFor(degree: number, alter: number): string | null {
  return SYLLABLE[`${degree}:${alter}`] ?? null;
}

export function makeNote(degree: number, octave: number, alter = 0): SolfaNote {
  return { degree, alter, octave, syllable: syllableFor(degree, alter) ?? syllableFor(degree, 0)! };
}

/** Semitones from doh, octave included — for "which octave is nearest". */
const height = (degree: number, octave: number, alter = 0) => MAJOR_STEPS[degree] + alter + 12 * octave;

/**
 * Pick the octave for a new note so it lands nearest to `from` (the note
 * being replaced, or the previous note). Typing m after d' gives m', not m.
 */
export function nearestOctave(degree: number, from: SolfaNote): number {
  const target = height(from.degree, from.octave, from.alter);
  let best = from.octave;
  let bestDist = Infinity;
  for (let o = from.octave - 1; o <= from.octave + 1; o++) {
    const d = Math.abs(height(degree, o) - target);
    if (d < bestDist || (d === bestDist && o === from.octave)) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

/** With nothing to go on, pick the octave that sits mid-range for the part. */
export function defaultOctave(degree: number, part: Pick<Part, 'range' | 'octaveShift'>, key: KeyName): number {
  const centre = (part.range[0] + part.range[1]) / 2;
  let best = 0;
  let bestDist = Infinity;
  for (let o = -2; o <= 2; o++) {
    const d = Math.abs(solfaToMidi(makeNote(degree, o), key, part.octaveShift) - centre);
    if (d < bestDist) {
      best = o;
      bestDist = d;
    }
  }
  return best;
}

export function shiftOctave(m: BarModel, refs: TokRef[], by: number): BarModel {
  let out = m;
  for (const r of refs) {
    const t = out[r.beat]?.[r.idx];
    if (t?.kind === 'note') out = setTok(out, r, { kind: 'note', note: { ...t.note, octave: t.note.octave + by } });
  }
  return out;
}

/** Raise/lower by a semitone where Curwen has a name for it. Returns null if not possible. */
export function alterNote(note: SolfaNote, alter: -1 | 0 | 1): SolfaNote | null {
  const syl = syllableFor(note.degree, alter);
  return syl ? { ...note, alter, syllable: syl } : null;
}

/* ---------- rhythm edits ---------- */

/** Re-divide a beat. Existing sound is kept: a note split in halves becomes "d.-". */
export function divideBeat(m: BarModel, beat: number, division: Division): BarModel {
  const out = clone(m);
  const old = out[beat];
  if (!old) return m;
  const durs = DIVISIONS[division];
  const first = old[0];
  out[beat] = durs.map((dur, i) => {
    const prev = old[i];
    if (prev) return { ...prev, dur } as Tok;
    // New slots continue what was sounding before them.
    return (first.kind === 'rest' ? { kind: 'rest', dur } : { kind: 'hold', dur }) as Tok;
  });
  return out;
}

export function divisionOf(beat: Tok[]): Division | null {
  const key = beat.map((t) => t.dur).join(',');
  for (const [name, durs] of Object.entries(DIVISIONS)) if (durs.join(',') === key) return name as Division;
  return null;
}

/* ---------- lyrics, one syllable per note onset ---------- */

/** "Lord have mer-cy" → ["Lord", "have", "mer-", "cy"]. */
export function lyricTokens(src: string): string[] {
  const out: string[] = [];
  for (const word of src.trim().split(/\s+/).filter(Boolean)) {
    if (word === '_' || word === '*' || /^[—~]+$/.test(word)) {
      out.push(word === '*' ? '*' : '_');
      continue;
    }
    const clean = word.replace(/[—~]+$/, '');
    const parts = clean.split('-');
    parts.forEach((p, i) => {
      if (p || i < parts.length - 1) out.push(i < parts.length - 1 ? `${p}-` : p);
    });
  }
  return out.filter((t) => t !== '-');
}

export function lyricsFromTokens(tokens: string[]): string {
  const t = tokens.map((x) => (x.trim() === '' ? '*' : x.trim().replace(/\s+/g, '')));
  while (t.length && t[t.length - 1] === '*') t.pop();
  return t.join(' ');
}

export function setSyllable(src: string, onset: number, text: string): string {
  const t = lyricTokens(src);
  while (t.length <= onset) t.push('*');
  t[onset] = text;
  return lyricsFromTokens(t);
}

/**
 * After an edit, carry each syllable over to the note that occupies the same
 * slot. Notes that disappear take their syllable with them; new notes start
 * without one. This is what keeps words "snapped" to their notes.
 */
export function realignLyrics(before: BarModel, after: BarModel, lyrics: string): string {
  const tokens = lyricTokens(lyrics);
  const bySlot = new Map<string, string>();
  for (const r of flatRefs(before)) {
    const i = onsetIndex(before, r);
    if (i >= 0 && tokens[i] !== undefined) bySlot.set(`${r.beat}:${r.idx}`, tokens[i]);
  }
  const out: string[] = [];
  for (const r of flatRefs(after)) {
    if (after[r.beat][r.idx].kind !== 'note') continue;
    out.push(bySlot.get(`${r.beat}:${r.idx}`) ?? '*');
  }
  // Keep any overflow syllables at the end rather than silently losing words.
  const onsetsBefore = flatRefs(before).filter((r) => before[r.beat][r.idx].kind === 'note').length;
  out.push(...tokens.slice(onsetsBefore));
  return lyricsFromTokens(out);
}
