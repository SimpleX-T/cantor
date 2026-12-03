import { parseBar } from './parse';
import { solfaToMidi } from './pitch';
import { TICKS_PER_BEAT } from './types';
import type { Diagnostic, Lyric, ParsedBar, PartTimeline, Score, TimelineEvent } from './types';

export const barTicks = (score: Pick<Score, 'beatsPerBar'>) => score.beatsPerBar * TICKS_PER_BEAT;

export function barCount(score: Score): number {
  return Math.max(1, ...score.parts.map((p) => Math.max(p.bars.length, p.lyrics.length)), score.annotations.length);
}

type LyricToken = { kind: 'syllable'; lyric: Lyric } | { kind: 'melisma' } | { kind: 'skip' };

/**
 * Lyrics for one bar: syllables separated by spaces, one per note onset.
 *   "Lord have mer-"  → three syllables, the last joined to the next bar
 *   "mer-cy"          → two syllables
 *   "_"               → the note continues the previous syllable (melisma)
 *   "*"               → the note gets no syllable
 */
export function parseLyrics(src: string): LyricToken[] {
  const out: LyricToken[] = [];
  for (const raw of src.trim().split(/\s+/).filter(Boolean)) {
    if (raw === '_' || /^[—~]+$/.test(raw)) {
      out.push({ kind: 'melisma' });
      continue;
    }
    if (raw === '*') {
      out.push({ kind: 'skip' });
      continue;
    }
    const word = raw.replace(/[—~]+$/, '');
    const parts = word.split('-');
    parts.forEach((p, i) => {
      if (!p) return;
      const hyphen = i < parts.length - 1;
      out.push({ kind: 'syllable', lyric: { text: p, hyphen } });
    });
  }
  return out;
}

export interface BuiltScore {
  barCount: number;
  barTicks: number;
  totalTicks: number;
  /** parsed[partIndex][bar] */
  parsed: ParsedBar[][];
  timelines: PartTimeline[];
  diagnostics: Diagnostic[];
}

export function buildScore(score: Score): BuiltScore {
  const bars = barCount(score);
  const bt = barTicks(score);
  const diagnostics: Diagnostic[] = [];
  const parsed: ParsedBar[][] = [];
  const timelines: PartTimeline[] = [];

  score.parts.forEach((part, partIndex) => {
    const events: TimelineEvent[] = [];
    const partParsed: ParsedBar[] = [];

    for (let bar = 0; bar < bars; bar++) {
      const pb = parseBar(part.bars[bar] ?? '', score.beatsPerBar);
      partParsed.push(pb);
      for (const e of pb.errors) diagnostics.push({ ...e, partIndex, bar });

      const onsets: TimelineEvent[] = [];
      for (const slot of pb.slots) {
        const abs = bar * bt + slot.start;
        const prev = events[events.length - 1];
        const contiguous = prev !== undefined && prev.start + prev.dur === abs;

        if (slot.kind === 'note' && slot.note) {
          const ev: TimelineEvent = {
            kind: 'note',
            start: abs,
            dur: slot.dur,
            bar,
            note: slot.note,
            midi: solfaToMidi(slot.note, score.key, part.octaveShift),
          };
          events.push(ev);
          onsets.push(ev);
        } else if (slot.kind === 'hold' && contiguous) {
          // "-" sustains whatever came before it, note or rest.
          prev.dur += slot.dur;
        } else if (slot.kind === 'rest' && contiguous && prev.kind === 'rest') {
          prev.dur += slot.dur;
        } else {
          events.push({ kind: 'rest', start: abs, dur: slot.dur, bar });
        }
      }

      const tokens = parseLyrics(part.lyrics[bar] ?? '');
      let t = 0;
      for (const ev of onsets) {
        const tok = tokens[t++];
        if (!tok) break;
        if (tok.kind === 'syllable') ev.lyric = tok.lyric;
        else if (tok.kind === 'melisma') ev.melisma = true;
      }
      if (tokens.length > onsets.length) {
        diagnostics.push({
          severity: 'warning',
          code: 'lyrics-overflow',
          partIndex,
          bar,
          message: `${tokens.length} syllables but only ${onsets.length} note${onsets.length === 1 ? '' : 's'} start in this bar.`,
        });
      }
    }
    parsed.push(partParsed);
    timelines.push({ partIndex, events });
  });

  return { barCount: bars, barTicks: bt, totalTicks: bars * bt, parsed, timelines, diagnostics };
}

/** The sounding note (if any) of a part at an absolute tick. */
export function noteAt(tl: PartTimeline, tick: number): TimelineEvent | undefined {
  // Events are sorted and non-overlapping; binary search.
  const ev = tl.events;
  let lo = 0;
  let hi = ev.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const e = ev[mid];
    if (tick < e.start) hi = mid - 1;
    else if (tick >= e.start + e.dur) lo = mid + 1;
    else return e.kind === 'note' ? e : undefined;
  }
  return undefined;
}
