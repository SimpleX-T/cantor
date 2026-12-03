import { gmProgram } from './instruments';
import type { BuiltScore } from './timeline';
import type { Score } from './types';
import { TICKS_PER_BEAT } from './types';

/** Standard MIDI File (format 1): a conductor track plus one track per part. */

function vlq(n: number): number[] {
  const bytes = [n & 0x7f];
  n >>= 7;
  while (n > 0) {
    bytes.unshift((n & 0x7f) | 0x80);
    n >>= 7;
  }
  return bytes;
}

const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n: number) => [(n >> 8) & 255, n & 255];
const ascii = (s: string) => Array.from(new TextEncoder().encode(s));

function track(events: { tick: number; data: number[] }[]): number[] {
  // Note-offs sort before note-ons at the same tick so repeated notes re-strike.
  events.sort((a, b) => a.tick - b.tick || (a.data[0] & 0xf0) - (b.data[0] & 0xf0));
  const body: number[] = [];
  let last = 0;
  for (const e of events) {
    body.push(...vlq(e.tick - last), ...e.data);
    last = e.tick;
  }
  body.push(0, 0xff, 0x2f, 0x00);
  return [...ascii('MTrk'), ...u32(body.length), ...body];
}

export function toMidi(score: Score, built: BuiltScore): Uint8Array {
  const ppq = (TICKS_PER_BEAT * score.beatUnit) / 4;
  const quarterBpm = (score.tempo * 4) / score.beatUnit;
  const usPerQuarter = Math.round(60_000_000 / quarterBpm);

  const meta = (type: number, data: number[]) => [0xff, type, ...vlq(data.length), ...data];
  const denomPow = Math.log2(score.beatUnit);
  const conductor = track([
    { tick: 0, data: meta(0x03, ascii(score.title || 'Untitled')) },
    { tick: 0, data: meta(0x51, [(usPerQuarter >> 16) & 255, (usPerQuarter >> 8) & 255, usPerQuarter & 255]) },
    { tick: 0, data: meta(0x58, [score.beatsPerBar, denomPow, 24, 8]) },
  ]);

  const tracks = score.parts.map((part, i) => {
    const ch = i >= 9 ? i + 1 : i; // skip the drum channel
    const evs: { tick: number; data: number[] }[] = [
      { tick: 0, data: meta(0x03, ascii(part.name)) },
      { tick: 0, data: [0xc0 | ch, gmProgram(part.instrument)] },
    ];
    for (const e of built.timelines[i].events) {
      if (e.kind !== 'note' || e.midi === undefined) continue;
      evs.push({ tick: e.start, data: [0x90 | ch, e.midi, 88] });
      evs.push({ tick: e.start + e.dur, data: [0x80 | ch, e.midi, 0] });
    }
    return track(evs);
  });

  const header = [...ascii('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length + 1), ...u16(ppq)];
  return new Uint8Array([...header, ...conductor, ...tracks.flat()]);
}
