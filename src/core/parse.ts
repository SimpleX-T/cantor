import { TICKS_PER_BEAT as T } from './types';
import type { Diagnostic, ParsedBar, Slot, SolfaNote } from './types';

/**
 * Bar grammar (one cell of the sol-fa grid):
 *
 *   bar   := beat ( (':' | '!' | ';' | '¦') beat )*
 *   beat  := item ( sep item )*          sep := '.' | ',' | '.,'
 *   item  := note | '-' | ''             ''  = rest
 *   note  := syllable octave*            octave := ' ¹ ² (up)  , ₁ ₂ (down)
 *
 * Beat division follows Curwen: `d.r` halves, `d.r.m` thirds,
 * `d.r.m.f` or `d,r.m,f` quarters, `d.,r` = three-quarters + quarter.
 *
 * A comma straight after a note is an octave mark (s,). It is only read as
 * a quarter-beat separator when another note follows it directly (d,r).
 */

const DIATONIC: Record<string, number> = { d: 0, r: 1, m: 2, f: 3, s: 4, l: 5, t: 6 };

/** Curwen chromatic names (plus common modern aliases). */
const CHROMATIC: Record<string, [number, number]> = {
  de: [0, 1], di: [0, 1],
  re: [1, 1], ri: [1, 1],
  fe: [3, 1], fi: [3, 1],
  se: [4, 1], si: [4, 1],
  le: [5, 1], li: [5, 1],
  ra: [1, -1],
  ma: [2, -1], me: [2, -1],
  lo: [5, -1],
  ta: [6, -1], te: [6, -1],
};

const BEAT_SEPARATORS = new Set([':', '!', ';', '¦']);
const HOLDS = new Set(['-', '–', '—', '_']);
const UP: Record<string, number> = { "'": 1, '’': 1, '‘': 1, '`': 1, '¹': 1, '²': 2 };
const DOWN: Record<string, number> = { '₁': 1, '₂': 2 };

const isWs = (c: string | undefined) => c === ' ' || c === '\t' || c === '\n';
const isNoteStart = (c: string | undefined) =>
  c !== undefined && Object.hasOwn(DIATONIC, c.toLowerCase());
const isItemStart = (c: string | undefined) => isNoteStart(c) || (c !== undefined && HOLDS.has(c));

interface Item {
  kind: 'note' | 'hold' | 'rest';
  note?: SolfaNote;
  from: number;
  to: number;
}

function err(message: string, from: number, to: number, code = 'syntax'): Diagnostic {
  return { severity: 'error', message, from, to, code };
}

/** Parse a note starting at i. Returns the note and the index after it. */
function readNote(s: string, i: number, end: number): { note: SolfaNote; next: number } {
  const two = s.slice(i, i + 2).toLowerCase();
  let degree: number;
  let alter = 0;
  let syllable: string;
  let j: number;
  if (two.length === 2 && Object.hasOwn(CHROMATIC, two) && i + 1 < end) {
    [degree, alter] = CHROMATIC[two];
    syllable = two;
    j = i + 2;
  } else {
    syllable = s[i].toLowerCase();
    degree = DIATONIC[syllable];
    j = i + 1;
  }

  let octave = 0;
  while (j < end) {
    const c = s[j];
    if (Object.hasOwn(UP, c)) {
      octave += UP[c];
      j++;
    } else if (Object.hasOwn(DOWN, c)) {
      octave -= DOWN[c];
      j++;
    } else if (c === ',') {
      // Count the run of commas, then decide whether the last one is a
      // quarter-beat separator (only if a note/hold follows immediately).
      let k = j;
      while (k < end && s[k] === ',') k++;
      const run = k - j;
      let peek = k;
      while (peek < end && isWs(s[peek])) peek++;
      if (isItemStart(s[peek]) && run >= 1) {
        octave -= run - 1;
        j = k - 1; // leave the last comma for the separator reader
      } else {
        octave -= run;
        j = k;
      }
      break;
    } else break;
  }
  return { note: { degree, alter, octave, syllable }, next: j };
}

function parseBeat(
  s: string,
  a: number,
  b: number,
  errors: Diagnostic[],
): { items: Item[]; seps: string[] } {
  const items: Item[] = [];
  const seps: string[] = [];
  let i = a;
  let expectItem = true;

  while (true) {
    while (i < b && isWs(s[i])) i++;
    if (i >= b) {
      if (expectItem) items.push({ kind: 'rest', from: i, to: i });
      break;
    }
    const c = s[i];
    if (expectItem) {
      if (c === '.' || c === ',') {
        items.push({ kind: 'rest', from: i, to: i });
      } else if (HOLDS.has(c)) {
        items.push({ kind: 'hold', from: i, to: i + 1 });
        i++;
      } else if (isNoteStart(c)) {
        const { note, next } = readNote(s, i, b);
        items.push({ kind: 'note', note, from: i, to: next });
        i = next;
      } else {
        errors.push(err(`“${c}” isn't a sol-fa note. Use d r m f s l t, - to hold, or leave blank for a rest.`, i, i + 1));
        i++;
        continue;
      }
      expectItem = false;
    } else {
      if (c === '.') {
        let k = i + 1;
        while (k < b && isWs(s[k])) k++;
        if (s[k] === ',') {
          seps.push('.,');
          i = k + 1;
        } else {
          seps.push('.');
          i++;
        }
        expectItem = true;
      } else if (c === ',') {
        seps.push(',');
        i++;
        expectItem = true;
      } else if (isItemStart(c)) {
        errors.push(err('Two notes in one beat need a “.” between them (d.r = two half-beats).', i, i + 1));
        seps.push('.');
        expectItem = true;
      } else {
        errors.push(err(`Unexpected “${c}”.`, i, i + 1));
        i++;
      }
    }
  }
  return { items, seps };
}

/** Split one beat's ticks among its items according to the separators. */
function beatDurations(seps: string[], n: number): number[] | string {
  if (n === 1) return [T];
  if (seps.every((x) => x === '.')) {
    if (n === 2) return [T / 2, T / 2];
    if (n === 3) return [T / 3, T / 3, T / 3];
    if (n === 4) return [T / 4, T / 4, T / 4, T / 4];
    return 'A beat can be split into at most four parts.';
  }
  if (seps.includes('.,')) {
    if (n === 2) return [(3 * T) / 4, T / 4];
    return '“.,” (dotted) only works between two items: d.,r';
  }
  // Curwen quarters: '.' splits halves, ',' splits a half into quarters.
  const groups: number[] = [1];
  for (const sep of seps) {
    if (sep === '.') groups.push(1);
    else groups[groups.length - 1]++;
  }
  if (groups.length !== 2) return 'Use “.” to split a beat into halves, then “,” to split a half: d,r.m,f';
  if (groups.some((g) => g > 2)) return 'A half-beat splits into at most two quarters.';
  return groups.flatMap((g) => Array(g).fill(T / 2 / g));
}

const cache = new Map<string, ParsedBar>();

/** Parsing is pure, so identical cells share one result (keeps React memo effective). */
export function parseBar(src: string, beatsPerBar: number): ParsedBar {
  const key = `${beatsPerBar}|${src}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const result = parseBarUncached(src, beatsPerBar);
  if (cache.size > 4000) cache.clear();
  cache.set(key, result);
  return result;
}

function parseBarUncached(src: string, beatsPerBar: number): ParsedBar {
  const errors: Diagnostic[] = [];
  let a = 0;
  let b = src.length;
  while (a < b && (isWs(src[a]) || src[a] === '|')) a++;
  while (b > a && (isWs(src[b - 1]) || src[b - 1] === '|')) b--;

  if (a === b) {
    return {
      slots: [{ start: 0, dur: beatsPerBar * T, kind: 'rest', from: 0, to: 0 }],
      beats: 0,
      empty: true,
      errors,
    };
  }

  // Split into beats.
  const beatRanges: [number, number][] = [];
  let start = a;
  for (let i = a; i < b; i++) {
    if (BEAT_SEPARATORS.has(src[i])) {
      beatRanges.push([start, i]);
      start = i + 1;
    }
  }
  beatRanges.push([start, b]);

  const slots: Slot[] = [];
  beatRanges.forEach(([ba, bb], beatIndex) => {
    const { items, seps } = parseBeat(src, ba, bb, errors);
    const durs = beatDurations(seps, items.length);
    let offset = beatIndex * T;
    if (typeof durs === 'string') {
      errors.push(err(durs, ba, bb, 'subdivision'));
      // Keep timing intact: treat the whole beat as its first item.
      slots.push({ ...items[0], start: offset, dur: T });
      return;
    }
    items.forEach((item, k) => {
      slots.push({ ...item, start: offset, dur: durs[k] });
      offset += durs[k];
    });
  });

  const beats = beatRanges.length;
  if (beats !== beatsPerBar) {
    errors.push({
      severity: 'error',
      code: 'beat-count',
      message: `This bar has ${beats} beat${beats === 1 ? '' : 's'}; the time signature needs ${beatsPerBar}.`,
      from: a,
      to: b,
    });
    const barTicks = beatsPerBar * T;
    // Keep the timeline aligned: drop overflow, pad with rest.
    const kept = slots.filter((sl) => sl.start < barTicks);
    const last = kept[kept.length - 1];
    if (last && last.start + last.dur > barTicks) last.dur = barTicks - last.start;
    if (beats < beatsPerBar) {
      kept.push({ start: beats * T, dur: barTicks - beats * T, kind: 'rest', from: b, to: b });
    }
    return { slots: kept, beats, empty: false, errors };
  }

  return { slots, beats, empty: false, errors };
}

/**
 * Normalise spacing the way sol-fa is printed: "d':-:m':m'" → "d' :- :m' :m'".
 * Only applied to bars that parse cleanly, so it never hides a mistake.
 */
export function formatBar(src: string, beatsPerBar: number): string {
  const parsed = parseBar(src, beatsPerBar);
  if (parsed.errors.length || parsed.empty) return src.trim();
  const trimmed = src.trim().replace(/^\|+|\|+$/g, '');
  const beats = trimmed.split(/[:!;¦]/).map((b) => b.replace(/\s+/g, ''));
  return beats.map((b, i) => (i === 0 ? b : ':' + b)).join(' ');
}
