import { keyInfo, midiName } from './pitch';
import { noteAt } from './timeline';
import type { BuiltScore } from './timeline';
import type { Diagnostic, Score, TimelineEvent } from './types';

export interface ChordLabel {
  tick: number;
  bar: number;
  /** Tick within the bar. */
  offset: number;
  /** Letter-name symbol: "G7", "Am/C". */
  symbol: string;
  /** Function in the key: "V7", "vi6". */
  roman: string;
}

interface Quality {
  intervals: number[];
  suffix: string;
  roman: (r: string) => string;
  seventh: boolean;
}

const upper = (r: string) => r;
const lower = (r: string) => r.toLowerCase();

// Ordered by preference when several fit.
const QUALITIES: Quality[] = [
  { intervals: [0, 4, 7], suffix: '', roman: upper, seventh: false },
  { intervals: [0, 3, 7], suffix: 'm', roman: lower, seventh: false },
  { intervals: [0, 4, 7, 10], suffix: '7', roman: (r) => `${r}7`, seventh: true },
  { intervals: [0, 3, 7, 10], suffix: 'm7', roman: (r) => `${lower(r)}7`, seventh: true },
  { intervals: [0, 4, 7, 11], suffix: 'maj7', roman: (r) => `${r}maj7`, seventh: true },
  { intervals: [0, 3, 6], suffix: 'dim', roman: (r) => `${lower(r)}°`, seventh: false },
  { intervals: [0, 3, 6, 10], suffix: 'm7♭5', roman: (r) => `${lower(r)}ø7`, seventh: true },
  { intervals: [0, 3, 6, 9], suffix: 'dim7', roman: (r) => `${lower(r)}°7`, seventh: true },
  { intervals: [0, 4, 8], suffix: '+', roman: (r) => `${r}+`, seventh: false },
  { intervals: [0, 5, 7], suffix: 'sus4', roman: (r) => `${r}sus4`, seventh: false },
  { intervals: [0, 4, 10], suffix: '7', roman: (r) => `${r}7`, seventh: true },
  { intervals: [0, 3, 10], suffix: 'm7', roman: (r) => `${lower(r)}7`, seventh: true },
  { intervals: [0, 4], suffix: '', roman: upper, seventh: false },
  { intervals: [0, 3], suffix: 'm', roman: lower, seventh: false },
  { intervals: [0, 7], suffix: '5', roman: (r) => `${r}5`, seventh: false },
];

const ROMAN: Record<number, string> = {
  0: 'I', 1: '♭II', 2: 'II', 3: '♭III', 4: 'III', 5: 'IV', 6: '♯IV',
  7: 'V', 8: '♭VI', 9: 'VI', 10: '♭VII', 11: 'VII',
};
const SHARP_NAMES = ['C', 'C♯', 'D', 'D♯', 'E', 'F', 'F♯', 'G', 'G♯', 'A', 'A♯', 'B'];
const FLAT_NAMES = ['C', 'D♭', 'D', 'E♭', 'E', 'F', 'G♭', 'G', 'A♭', 'A', 'B♭', 'B'];

const sameSet = (a: number[], b: Set<number>) => a.length === b.size && a.every((x) => b.has(x));

/** Name the chord formed by a set of MIDI notes, relative to the key. */
export function nameChord(midis: number[], score: Pick<Score, 'key'>): Omit<ChordLabel, 'tick' | 'bar' | 'offset'> | null {
  if (midis.length < 2) return null;
  const k = keyInfo(score.key);
  const names = k.fifths < 0 ? FLAT_NAMES : SHARP_NAMES;
  const bass = Math.min(...midis);
  const pcs = new Set(midis.map((m) => ((m % 12) + 12) % 12));
  if (pcs.size < 2) return null;

  // Try every pitch class as root, bass first so root position wins ties.
  const candidates = [bass % 12, ...[...pcs].filter((p) => p !== bass % 12)];
  for (const q of QUALITIES) {
    for (const root of candidates) {
      const rel = new Set([...pcs].map((p) => (p - root + 12) % 12));
      if (!sameSet(q.intervals, rel)) continue;
      const bassInt = (bass % 12 - root + 12) % 12;
      const deg = (root - k.pc + 12) % 12;
      let figure = '';
      if (bassInt === q.intervals[1]) figure = q.seventh ? '65' : '6';
      else if (bassInt === q.intervals[2]) figure = q.seventh ? '43' : '64';
      else if (q.seventh && bassInt === q.intervals[q.intervals.length - 1]) figure = '42';
      let roman = q.roman(ROMAN[deg]);
      if (figure) roman = q.seventh ? roman.replace(/7$/, '') + figure : roman + figure;
      const slash = bassInt === 0 ? '' : `/${names[bass % 12]}`;
      return { symbol: `${names[root]}${q.suffix}${slash}`, roman };
    }
  }
  return null;
}

export interface Analysis {
  chords: ChordLabel[];
  issues: Diagnostic[];
}

export function analyse(score: Score, built: BuiltScore): Analysis {
  const issues: Diagnostic[] = [];
  const chords: ChordLabel[] = [];
  const tls = built.timelines;
  const n = score.parts.length;
  const bt = built.barTicks;

  // 1. Ranges — one warning per part per bar.
  score.parts.forEach((part, pi) => {
    const flagged = new Set<number>();
    for (const e of tls[pi].events) {
      if (e.kind !== 'note' || e.midi === undefined || flagged.has(e.bar)) continue;
      const [lo, hi] = part.range;
      if (e.midi < lo || e.midi > hi) {
        flagged.add(e.bar);
        issues.push({
          severity: 'warning',
          code: 'range',
          partIndex: pi,
          bar: e.bar,
          tick: e.start - e.bar * bt,
          message: `${midiName(e.midi)} is ${e.midi < lo ? 'below' : 'above'} a comfortable ${part.name.toLowerCase()} range (${midiName(lo)}–${midiName(hi)}).`,
        });
      }
    }
  });

  // 2. Vertical slices at every onset.
  const ticks = [...new Set(tls.flatMap((t) => t.events.filter((e) => e.kind === 'note').map((e) => e.start)))].sort(
    (a, b) => a - b,
  );
  const slices = ticks.map((tick) => ({ tick, notes: tls.map((tl) => noteAt(tl, tick)) }));
  let lastSymbol = '';

  const seen = new Set<string>();
  const push = (d: Diagnostic) => {
    const key = `${d.code}|${d.bar}|${d.tick}|${d.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      issues.push(d);
    }
  };

  slices.forEach(({ tick, notes }, si) => {
    const bar = Math.floor(tick / bt);
    const offset = tick - bar * bt;
    const sounding = notes.filter((e): e is TimelineEvent => !!e && e.midi !== undefined);

    const chord = nameChord(sounding.map((e) => e.midi!), score);
    if (chord && (chord.symbol !== lastSymbol || offset === 0)) {
      chords.push({ tick, bar, offset, ...chord });
      lastSymbol = chord.symbol;
    }

    // Crossing and spacing between adjacent parts.
    for (let i = 0; i < n - 1; i++) {
      const a = notes[i];
      const b = notes[i + 1];
      if (!a?.midi || !b?.midi) continue;
      if (a.midi < b.midi) {
        push({
          severity: 'warning',
          code: 'crossing',
          partIndex: i,
          bar,
          tick: offset,
          message: `${score.parts[i].name} (${midiName(a.midi)}) is below ${score.parts[i + 1].name} (${midiName(b.midi)}) — voices cross.`,
        });
      } else if (i + 1 < n - 1 && a.midi - b.midi > 12) {
        push({
          severity: 'info',
          code: 'spacing',
          partIndex: i,
          bar,
          tick: offset,
          message: `More than an octave between ${score.parts[i].name} and ${score.parts[i + 1].name}.`,
        });
      }
    }

    // Parallel fifths / octaves against the previous slice.
    if (si === 0) return;
    const prev = slices[si - 1].notes;
    // The whole choir moving in unison/octaves is a deliberate texture, not a fault.
    const onePc = (ns: (TimelineEvent | undefined)[]) =>
      new Set(ns.filter((e) => e?.midi !== undefined).map((e) => e!.midi! % 12)).size === 1;
    if (onePc(prev) && onePc(notes)) return;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const a1 = prev[i], b1 = prev[j], a2 = notes[i], b2 = notes[j];
        if (!a1?.midi || !b1?.midi || !a2?.midi || !b2?.midi) continue;
        if (a1 === a2 || b1 === b2) continue; // one voice held
        const da = a2.midi - a1.midi;
        const db = b2.midi - b1.midi;
        if (da === 0 || db === 0 || Math.sign(da) !== Math.sign(db)) continue;
        const i1 = Math.abs(a1.midi - b1.midi) % 12;
        const i2 = Math.abs(a2.midi - b2.midi) % 12;
        const kind = i1 === 7 && i2 === 7 ? 'fifths' : i1 === 0 && i2 === 0 ? 'octaves' : null;
        if (!kind) continue;
        push({
          severity: 'warning',
          code: `parallel-${kind}`,
          partIndex: i,
          bar,
          tick: offset,
          message: `Parallel ${kind} between ${score.parts[i].name} and ${score.parts[j].name}.`,
        });
      }
    }
  });

  return { chords, issues };
}
