import { TICKS_PER_BEAT as T } from './types';
import type { Lyric, Score, SolfaNote, TimelineEvent } from './types';
import type { BuiltScore } from './timeline';

/**
 * Turns a part's timeline into engraver-ready chunks: notes split at bar
 * lines and into notatable values (tied), triplet beats grouped. Both the
 * ABC and MusicXML writers render from this, so they can't disagree.
 */

export type NoteType = 'whole' | 'half' | 'quarter' | 'eighth' | '16th' | '32nd' | '64th';

export interface Chunk {
  kind: 'note' | 'rest';
  /** Actual duration in ticks. */
  ticks: number;
  /** Written value in 64th notes (before tuplet scaling). */
  written64: number;
  type: NoteType;
  dots: number;
  midi?: number;
  note?: SolfaNote;
  tieStart?: boolean;
  tieStop?: boolean;
  tuplet?: { start: boolean; stop: boolean; count: number };
  /** Whole-bar rest: engrave centred, not as a duration. */
  barRest?: boolean;
  lyric?: Lyric;
  melisma?: boolean;
  /** Tick offset from the start of the bar. */
  offset: number;
}

const VALUES: [number, NoteType, number][] = [
  [64, 'whole', 0], [48, 'half', 1], [32, 'half', 0], [24, 'quarter', 1],
  [16, 'quarter', 0], [12, 'eighth', 1], [8, 'eighth', 0], [6, '16th', 1],
  [4, '16th', 0], [3, '32nd', 1], [2, '32nd', 0], [1, '64th', 0],
];

export const ticksPer64 = (score: Pick<Score, 'beatUnit'>) => (T * score.beatUnit) / 64;

interface Piece {
  ev: TimelineEvent;
  offset: number; // within bar
  ticks: number;
  tieStart: boolean;
  tieStop: boolean;
  first: boolean; // carries the lyric
}

function piecesForBar(events: TimelineEvent[], barStart: number, barEnd: number): Piece[] {
  const out: Piece[] = [];
  for (const ev of events) {
    const s = Math.max(ev.start, barStart);
    const e = Math.min(ev.start + ev.dur, barEnd);
    if (e <= s) continue;
    out.push({
      ev,
      offset: s - barStart,
      ticks: e - s,
      tieStop: ev.kind === 'note' && ev.start < barStart,
      tieStart: ev.kind === 'note' && ev.start + ev.dur > barEnd,
      first: ev.start >= barStart,
    });
  }
  return out;
}

function splitDyadic(units: number): [number, NoteType, number][] {
  const out: [number, NoteType, number][] = [];
  let rest = units;
  while (rest > 0) {
    const v = VALUES.find(([u]) => u <= rest)!;
    out.push(v);
    rest -= v[0];
  }
  return out;
}

export function notateBar(score: Score, built: BuiltScore, partIndex: number, bar: number): Chunk[] {
  const bt = built.barTicks;
  const barStart = bar * bt;
  const t64 = ticksPer64(score);
  const events = built.timelines[partIndex].events;
  let pieces = piecesForBar(events, barStart, barStart + bt);

  if (pieces.length === 1 && pieces[0].ev.kind === 'rest' && pieces[0].ticks === bt) {
    const units = bt / t64;
    const [, type, dots] = VALUES.find(([u]) => u <= units)!;
    return [{ kind: 'rest', ticks: bt, written64: units, type, dots, barRest: true, offset: 0 }];
  }

  // A beat is a triplet beat if any piece boundary inside it is off the
  // dyadic grid. Cut pieces at the edges of such beats.
  const tripletBeats = new Set<number>();
  for (const p of pieces) {
    for (const edge of [p.offset, p.offset + p.ticks]) {
      if (edge % t64 !== 0) tripletBeats.add(Math.floor(edge / T));
    }
  }
  if (tripletBeats.size) {
    const cut: Piece[] = [];
    for (const p of pieces) {
      let s = p.offset;
      const end = p.offset + p.ticks;
      while (s < end) {
        const beat = Math.floor(s / T);
        const nextEdge = Math.min(end, (beat + 1) * T);
        const crossesTriplet =
          tripletBeats.has(beat) || (nextEdge < end && tripletBeats.has(beat + 1));
        const e = crossesTriplet ? nextEdge : end;
        cut.push({
          ...p,
          offset: s,
          ticks: e - s,
          tieStop: s === p.offset ? p.tieStop : p.ev.kind === 'note',
          tieStart: e === end ? p.tieStart : p.ev.kind === 'note',
          first: s === p.offset && p.first,
        });
        s = e;
      }
    }
    pieces = cut;
  }

  const chunks: Chunk[] = [];
  for (const p of pieces) {
    const beat = Math.floor(p.offset / T);
    const base = {
      kind: p.ev.kind,
      midi: p.ev.midi,
      note: p.ev.note,
    } as const;

    if (tripletBeats.has(beat)) {
      // Three in the time of two: a third of a beat is written as half a beat.
      const written64 = Math.round(((p.ticks / T) * (64 / score.beatUnit) * 3) / 2);
      const v = VALUES.find(([u]) => u === written64);
      const [, type, dots] = v ?? splitDyadic(written64)[0];
      chunks.push({
        ...base,
        ticks: p.ticks,
        written64,
        type,
        dots,
        tieStart: p.tieStart,
        tieStop: p.tieStop,
        lyric: p.first ? p.ev.lyric : undefined,
        melisma: p.first ? p.ev.melisma : undefined,
        offset: p.offset,
        tuplet: { start: false, stop: false, count: 0 },
      });
      continue;
    }

    const parts = splitDyadic(p.ticks / t64);
    let off = p.offset;
    parts.forEach(([u, type, dots], i) => {
      const isFirst = i === 0;
      const isLast = i === parts.length - 1;
      chunks.push({
        ...base,
        ticks: u * t64,
        written64: u,
        type,
        dots,
        tieStop: isFirst ? p.tieStop : p.ev.kind === 'note',
        tieStart: isLast ? p.tieStart : p.ev.kind === 'note',
        lyric: isFirst && p.first ? p.ev.lyric : undefined,
        melisma: isFirst && p.first ? p.ev.melisma : undefined,
        offset: off,
      });
      off += u * t64;
    });
  }

  // Mark tuplet group boundaries per triplet beat.
  for (const beat of tripletBeats) {
    const group = chunks.filter((c) => c.tuplet && Math.floor(c.offset / T) === beat);
    group.forEach((c, i) => {
      c.tuplet = { start: i === 0, stop: i === group.length - 1, count: group.length };
    });
  }

  for (const c of chunks) {
    if (c.kind === 'rest') {
      c.tieStart = false;
      c.tieStop = false;
    }
  }
  return chunks;
}
