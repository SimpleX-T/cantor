import { notateBar } from './notation';
import type { Chunk } from './notation';
import { keyInfo, signatureFor, spell } from './pitch';
import type { BuiltScore } from './timeline';
import type { Clef, Score } from './types';

export interface AbcOptions {
  /** 'open' = one staff per part; 'closed' = SA on treble, TB on bass. */
  layout: 'open' | 'closed';
  barsPerLine: number;
  /** Optional subset of part indices to include (defaults to all parts). */
  partIndices?: number[];
  /** Include title/composer/tempo header directives (default true). */
  includeHeader?: boolean;
  /** Include lyrics lines (default true). */
  showLyrics?: boolean;
  /** Include bar annotations/markings (default true). */
  showAnnotations?: boolean;
  /** Show bar numbers: 0 = first bar per system, 1 = every bar, false = off. */
  barNumbers?: 0 | 1 | false;
  /** Optional vertical spacing preset for print/PDF engraving. */
  density?: 'compact' | 'standard' | 'spacious';
}

const ACC = { '-2': '__', '-1': '_', '0': '=', '1': '^', '2': '^^' } as Record<string, string>;
const clean = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const voiceId = (i: number) => `P${i}`;

function abcPitch(letterIndex: number, octave: number): string {
  const L = 'CDEFGAB'[letterIndex];
  if (octave >= 5) return L.toLowerCase() + "'".repeat(octave - 5);
  return L + ','.repeat(Math.max(0, 4 - octave));
}

function lyricToken(c: Chunk): string {
  if (c.kind !== 'note') return '';
  if (c.tieStop) return ''; // ABC skips tied continuations for alignment
  if (c.melisma) return '_ ';
  if (!c.lyric) return '* ';
  const text = c.lyric.text.replace(/([-_*~\\|])/g, '\\$1');
  return c.lyric.hyphen ? `${text}-` : `${text} `;
}

const DENSITY_DIRECTIVES: Record<'compact' | 'standard' | 'spacious', string[]> = {
  compact: ['%%staffsep 22', '%%sysstaffsep 18', '%%vocalspace 6', '%%topspace 0', '%%musicspace 2'],
  standard: ['%%staffsep 32', '%%sysstaffsep 26', '%%vocalspace 10', '%%topspace 4', '%%musicspace 6'],
  spacious: ['%%staffsep 44', '%%sysstaffsep 36', '%%vocalspace 14', '%%topspace 8', '%%musicspace 12'],
};

export function toAbc(score: Score, built: BuiltScore, opts: AbcOptions): string {
  const k = keyInfo(score.key);
  const sig = signatureFor(score.key);
  const quarterBpm = Math.round((score.tempo * 4) / score.beatUnit);
  const includeHeader = opts.includeHeader ?? true;
  const showLyrics = opts.showLyrics ?? true;
  const showAnnotations = opts.showAnnotations ?? true;

  const indices =
    opts.partIndices && opts.partIndices.length > 0
      ? opts.partIndices.filter((i) => i >= 0 && i < score.parts.length)
      : score.parts.map((_, i) => i);
  const activeIndices = indices.length > 0 ? indices : score.parts.map((_, i) => i);
  const n = activeIndices.length;

  const clefFor = (clef: Clef, pos: number): string => {
    if (opts.layout === 'closed' && n >= 2) return pos < Math.ceil(n / 2) ? 'treble' : 'bass';
    return clef;
  };

  const head: string[] = ['X:1'];
  if (includeHeader) {
    head.push(`T:${clean(score.title) || 'Untitled'}`);
    if (clean(score.composer)) head.push(`C:${clean(score.composer)}`);
  }
  head.push(`M:${score.beatsPerBar}/${score.beatUnit}`, 'L:1/64');
  if (includeHeader) head.push(`Q:1/4=${quarterBpm}`);
  if (opts.density) head.push(...DENSITY_DIRECTIVES[opts.density]);
  if (opts.barNumbers === 0 || opts.barNumbers === 1) head.push(`%%barnumbers ${opts.barNumbers}`);

  if (opts.layout === 'closed' && n >= 2) {
    const half = Math.ceil(n / 2);
    const top = activeIndices.slice(0, half).map((_, i) => voiceId(i)).join(' ');
    const bottom = activeIndices.slice(half).map((_, i) => voiceId(i + half)).join(' ');
    head.push(`%%score {(${top}) | (${bottom})}`);
  } else if (n === 1) {
    head.push(`%%score ${voiceId(0)}`);
  } else {
    head.push(`%%score [${activeIndices.map((_, i) => voiceId(i)).join(' ')}]`);
  }
  activeIndices.forEach((pi, pos) => {
    const p = score.parts[pi];
    const clef = clefFor(p.clef, pos);
    const name = opts.layout === 'closed' && n >= 2 ? '' : ` name="${clean(p.name)}" snm="${clean(p.short)}."`;
    head.push(`V:${voiceId(pos)} clef=${clef}${name}`);
  });
  head.push(`K:${k.name}`);

  const body: string[] = [];
  for (let line = 0; line * opts.barsPerLine < built.barCount; line++) {
    const first = line * opts.barsPerLine;
    const last = Math.min(built.barCount, first + opts.barsPerLine);
    activeIndices.forEach((pi, pos) => {
      const part = score.parts[pi];
      const clef = clefFor(part.clef, pos);
      // abcjs draws treble-8 an octave above sounding pitch; compensate.
      const writeShift = clef === 'treble-8' ? 1 : 0;
      const notes: string[] = [];
      const words: string[] = [];
      for (let bar = first; bar < last; bar++) {
        const chunks = notateBar(score, built, pi, bar);
        const accState = new Map<string, number>();
        let s = '';
        const ann = showAnnotations ? clean(score.annotations[bar] ?? '') : '';
        if (ann && pos === 0) s += `"^${ann.replace(/"/g, "'")}"`;
        for (const c of chunks) {
          if (c.tuplet?.start) s += `(3:2:${c.tuplet.count}`;
          if (c.kind === 'rest') {
            s += `z${c.written64}`;
          } else {
            const sp = spell(c.note!, score.key, c.midi!);
            const octave = sp.octave + writeShift;
            const id = `${sp.letterIndex}:${octave}`;
            const current = accState.get(id) ?? sig[sp.letterIndex];
            if (current !== sp.accidental) {
              s += ACC[String(sp.accidental)];
              accState.set(id, sp.accidental);
            }
            s += abcPitch(sp.letterIndex, octave) + c.written64;
            if (c.tieStart) s += '-';
          }
          s += c.tuplet && !c.tuplet.stop ? '' : ' ';
          if (showLyrics) words.push(lyricToken(c));
        }
        notes.push(s.trim());
      }
      const barline = last === built.barCount ? ' |]' : ' |';
      body.push(`[V:${voiceId(pos)}] ${notes.join(' | ')}${barline}`);
      if (showLyrics) {
        const w = words.filter(Boolean).join('').trim();
        if (w.replace(/[*\s]/g, '')) body.push(`w: ${w}`);
      }
    });
  }
  return [...head, ...body].join('\n') + '\n';
}
