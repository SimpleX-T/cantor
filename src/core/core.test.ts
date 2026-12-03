import { describe, expect, it } from 'vitest';
import abcjs from 'abcjs';
import { parseBar, formatBar } from './parse';
import { solfaToMidi, spell, unmarkedDohMidi } from './pitch';
import { fromText, toText } from './text';
import { emptyScore, makeScoreSlug } from './presets';
import { buildScore, noteAt } from './timeline';
import { notateBar } from './notation';
import { toAbc } from './abc';
import { decodeCantorFile, encodeCantorFile, isCantorBinary } from './cantorFile';
import { toMusicXml } from './musicxml';
import { toMidi } from './midi';
import { analyse, nameChord } from './analysis';
import { TICKS_PER_BEAT as T } from './types';
import type { Score } from './types';

const shape = (s: string, beats = 4) =>
  parseBar(s, beats).slots.map((x) => `${x.kind === 'note' ? x.note!.syllable + (x.note!.octave > 0 ? "'" : x.note!.octave < 0 ? ',' : '') : x.kind}@${x.start}/${x.dur}`);

describe('parseBar', () => {
  it('reads a plain four-beat bar', () => {
    expect(shape("d' :- :m' :m'")).toEqual([`d'@0/48`, 'hold@48/48', `m'@96/48`, `m'@144/48`]);
  });
  it('accepts handwritten separators and no spaces', () => {
    expect(shape("d'!-;m':m'")).toEqual(shape("d' :- :m' :m'"));
  });
  it('splits halves, thirds, quarters and dotted', () => {
    expect(shape('d.r :m :f :s')).toEqual(['d@0/24', 'r@24/24', 'm@48/48', 'f@96/48', 's@144/48']);
    expect(shape('d.r.m', 1)).toEqual(['d@0/16', 'r@16/16', 'm@32/16']);
    expect(shape('d,r.m,f', 1)).toEqual(['d@0/12', 'r@12/12', 'm@24/12', 'f@36/12']);
    expect(shape('d.,r', 1)).toEqual(['d@0/36', 'r@36/12']);
    expect(shape('d.', 1)).toEqual(['d@0/24', 'rest@24/24']);
  });
  it('treats commas after a note as low-octave marks', () => {
    const bar = parseBar('s, :- :s,.l, :t,', 4);
    expect(bar.errors).toEqual([]);
    expect(bar.slots.map((s) => s.note?.octave)).toEqual([-1, undefined, -1, -1, -1]);
  });
  it('reads chromatic syllables', () => {
    const bar = parseBar('fe :ta :de :ma', 4);
    expect(bar.errors).toEqual([]);
    expect(bar.slots.map((s) => [s.note!.degree, s.note!.alter])).toEqual([[3, 1], [6, -1], [0, 1], [2, -1]]);
  });
  it('treats an empty cell as a whole-bar rest', () => {
    const bar = parseBar('   ', 4);
    expect(bar.empty).toBe(true);
    expect(bar.slots).toEqual([{ start: 0, dur: 4 * T, kind: 'rest', from: 0, to: 0 }]);
  });
  it('reports wrong beat counts but keeps timing intact', () => {
    const bar = parseBar("d' :- t :l", 4);
    expect(bar.errors.map((e) => e.code)).toContain('beat-count');
    const end = bar.slots[bar.slots.length - 1];
    expect(end.start + end.dur).toBe(4 * T);
  });
  it('explains a missing beat-split', () => {
    const bar = parseBar('dr :m :f :s', 4);
    expect(bar.errors[0].message).toMatch(/“\.”/);
  });
  it('rejects junk with a position', () => {
    const bar = parseBar('d :q :m :f', 4);
    expect(bar.errors[0]).toMatchObject({ from: 3, to: 4 });
  });
  it('normalises spacing', () => {
    expect(formatBar("d':-:m':m'", 4)).toBe("d' :- :m' :m'");
  });
});

describe('pitch', () => {
  it('uses the Curwen doh position', () => {
    expect(unmarkedDohMidi('C')).toBe(60);
    expect(unmarkedDohMidi('F')).toBe(65);
    expect(unmarkedDohMidi('G')).toBe(55);
  });
  it('applies the part octave shift', () => {
    const s = { degree: 4, alter: 0, octave: 1, syllable: 's' };
    expect(solfaToMidi(s, 'C', 0)).toBe(79); // soprano s' = G5
    expect(solfaToMidi(s, 'C', -1)).toBe(67); // tenor s' sounds G4
  });
  it('spells chromatics from the scale degree', () => {
    const fe = { degree: 3, alter: 1, octave: 0, syllable: 'fe' };
    const ta = { degree: 6, alter: -1, octave: 0, syllable: 'ta' };
    expect(spell(fe, 'C', solfaToMidi(fe, 'C', 0))).toMatchObject({ letter: 'F', accidental: 1, octave: 4 });
    expect(spell(ta, 'C', solfaToMidi(ta, 'C', 0))).toMatchObject({ letter: 'B', accidental: -1, octave: 4 });
    const t = { degree: 6, alter: 0, octave: 0, syllable: 't' };
    expect(spell(t, 'Gb', solfaToMidi(t, 'Gb', 0))).toMatchObject({ letter: 'F', accidental: 0, inSignature: true });
  });
});

const SAMPLE_CHORAL_TEXT = `title: Lord Have Mercy
composer: devtochukwu
key: C
time: 4/4
tempo: 72
parts: S A T B

@  |   | | | | Refrain
S  | - :- :m' :s' | d' :- :m' :m' | r' :- :f' :f' | m' :- :s' :s' | f' :- :m' :r'
S~ | oh _ | Lord have mer- | cy oh _ | Lord have mer- | cy oh _
A  |   | d' :- :r' :d' | t :- :- :- | - :- :t :l | s :- :m' :r'
A~ |   | Lord have mer- | cy | have mer- | cy oh _
T  |   | s' :- :l' :l' | s' :- :- :- | - :- :m' :m' | r' :- :m' :r'
T~ |   | Lord have mer- | cy | have mer- | cy oh _
B  |   | d' :- :t :l | s :- :- :- | l :- :s :f | m :- :m' :r'
B~ |   | Lord have mer- | cy | Lord have mer- | cy oh _

@  |   |   |   |
S  | d' :- :m' :m' | r' :- :r' :- | d' :- :- :- | - :- :- :-
S~ | Lord have mer- | cy oh | us |
A  | d' :- :d' :d' | t :- :t :- | s :- :l :l | s :- :- :-
A~ | Lord have mer- | cy oh | Lord have mer- | cy
T  | d' :- :l' :s' | f' :- :f' :- | m' :- :f :f | m :- :- :-
T~ | Lord have mer- | cy oh | Lord have mer- | cy
B  | d' :- :d :m | s :- :s, :- | d :- :- :- | - :- :- :-
B~ | Lord have mer- | cy oh | us |

@  |   | ② |   |
S  |   | - :- :m' :s' | l' :- :f' :m' | r' :- :m' :f'
S~ |   | oh _ | Christ have mer- | cy oh _
A  |   |   |   |
T  |   |   |   |
B  |   |   |   |

@  |   | Refrain |   |   |
S  | s' :- :m' :r' | d' :- :m' :s' | d' :- :m' :m' | r' :- :r' :- | d' :- :- :-
S~ | Christ have mer- | cy oh _ | Christ have mer- | cy oh | us
A  |   |   |   |   |
T  |   |   |   |   |
B  |   |   |   |   |
`;

describe('4-part choral score fixture', () => {
  const { score, errors } = fromText(SAMPLE_CHORAL_TEXT);
  const built = buildScore(score);

  it('loads cleanly', () => {
    expect(errors).toEqual([]);
    expect(score.parts.map((p) => p.short)).toEqual(['S', 'A', 'T', 'B']);
    expect(built.barCount).toBe(18);
    expect(built.diagnostics.filter((d) => d.severity === 'error')).toEqual([]);
  });
  it('places annotations on the right bars', () => {
    expect(score.annotations[4]).toBe('Refrain');
    expect(score.annotations[10]).toBe('②');
    expect(score.annotations[14]).toBe('Refrain');
  });
  it('aligns systems even when trailing bars are empty', () => {
    expect(score.parts[1].bars[8]).toBe('s :- :- :-');
    expect(score.parts[1].bars[9]).toBe('');
    expect(score.parts[0].bars[10]).toBe("- :- :m' :s'");
    expect(score.parts[0].bars[17]).toBe("d' :- :- :-");
    expect(score.parts[0].lyrics[17]).toBe('us');
    expect(score.parts[1].lyrics[8]).toBe('cy');
  });
  it('starts with a two-beat rest then the pickup', () => {
    const s = built.timelines[0].events;
    expect(s[0]).toMatchObject({ kind: 'rest', start: 0, dur: 2 * T });
    expect(s[1]).toMatchObject({ kind: 'note', midi: 76, lyric: { text: 'oh', hyphen: false } });
  });
  it('holds the final soprano doh across the bar line', () => {
    const ev = noteAt(built.timelines[0], 7 * 4 * T);
    expect(ev).toMatchObject({ midi: 72, start: 7 * 4 * T, dur: 8 * T, lyric: { text: 'us' } });
  });
  it('sounds the right chord on “cy” of bar 7 (G7)', () => {
    const tick = 6 * 4 * T;
    const midis = built.timelines.map((tl) => noteAt(tl, tick)?.midi);
    expect(midis).toEqual([74, 71, 65, 55]); // D5 B4 F4 G3
    expect(nameChord(midis as number[], score)).toEqual({ symbol: 'G7', roman: 'V7' });
  });
  it('ends on a C major chord', () => {
    const tick = 7 * 4 * T;
    const midis = built.timelines.map((tl) => noteAt(tl, tick)?.midi) as number[];
    expect(nameChord(midis, score)?.symbol).toBe('C');
  });
  it('round-trips through the text format', () => {
    const again = fromText(toText(score));
    expect(again.errors).toEqual([]);
    expect(again.score.parts.map((p) => p.bars)).toEqual(score.parts.map((p) => p.bars));
    expect(again.score.parts.map((p) => p.lyrics)).toEqual(score.parts.map((p) => p.lyrics));
    expect(again.score.annotations).toEqual(score.annotations);
  });

  it('notates the held doh as a tied whole note into a whole-bar continuation', () => {
    const b8 = notateBar(score, built, 0, 7);
    const b9 = notateBar(score, built, 0, 8);
    expect(b8).toHaveLength(1);
    expect(b8[0]).toMatchObject({ type: 'whole', tieStart: true, lyric: { text: 'us' } });
    expect(b9[0]).toMatchObject({ type: 'whole', tieStop: true });
  });

  it('produces ABC that abcjs parses without warnings, lyrics aligned', () => {
    for (const layout of ['open', 'closed'] as const) {
      const abc = toAbc(score, built, { layout, barsPerLine: 4 });
      const [tune] = abcjs.parseOnly(abc);
      expect(tune.warnings ?? []).toEqual([]);
    }
    const abc = toAbc(score, built, { layout: 'open', barsPerLine: 4 });
    const [tune] = abcjs.parseOnly(abc);
    // First staff line, soprano voice: collect lyric text per note.
    const voice = tune.lines[0].staff![0].voices![0];
    const sung = voice
      .filter((el) => el.el_type === 'note' && !el.rest)
      .map((el) => ((el as { lyric?: { syllable: string }[] }).lyric ?? []).map((l) => l.syllable).join(''));
    expect(sung.slice(0, 5)).toEqual(['oh', '', 'Lord', 'have', 'mer']);
    expect(abc).toContain('w: oh _ Lord have mer-cy oh _ Lord');
  });

  it('supports compact PDF ABC options (filtered parts, headerless, no lyrics, bar numbers) without warnings', () => {
    const abc = toAbc(score, built, {
      layout: 'closed',
      barsPerLine: 5,
      partIndices: [0, 3],
      includeHeader: false,
      showLyrics: false,
      showAnnotations: false,
      barNumbers: 0,
      density: 'compact',
    });
    expect(abc).not.toContain('T:');
    expect(abc).not.toContain('w:');
    expect(abc).not.toContain('"^Refrain"');
    expect(abc).toContain('%%staffsep 22');
    expect(abc).toContain('%%barnumbers 0');
    const [tune] = abcjs.parseOnly(abc);
    expect(tune.warnings ?? []).toEqual([]);
  });

  it('exports MusicXML and MIDI', () => {
    const xml = toMusicXml(score, built);
    expect(xml).toContain('<work-title>Lord Have Mercy</work-title>');
    expect(xml.match(/<measure /g)).toHaveLength(18 * 4);
    expect(xml).toContain('<clef-octave-change>-1</clef-octave-change>');
    const midi = toMidi(score, built);
    expect(String.fromCharCode(...midi.slice(0, 4))).toBe('MThd');
    expect(midi[11]).toBe(5); // conductor + 4 parts
  });

  it('flags real voice-leading issues on the sheet', () => {
    const { issues, chords } = analyse(score, built);
    expect(chords.length).toBeGreaterThan(10);
    // Bar 2→3: S/T and S/B move E–A to D–G in fifths, T/B in octaves.
    const bar3 = issues.filter((i) => i.bar === 2).map((i) => i.code);
    expect(bar3).toEqual(['parallel-fifths', 'parallel-fifths', 'parallel-octaves']);
    // Bar 5 "oh" is sung in octaves by everyone on purpose: no noise.
    expect(issues.some((i) => i.bar === 4 && i.code.startsWith('parallel'))).toBe(false);
    // Bass m' in bar 5 is E4 — high for a bass.
    expect(issues.some((i) => i.code === 'range' && i.partIndex === 3 && i.bar === 4)).toBe(true);
  });
});

describe('analysis', () => {
  it('names inversions and functions', () => {
    const key = { key: 'C' as const };
    expect(nameChord([60, 64, 67], key)).toEqual({ symbol: 'C', roman: 'I' });
    expect(nameChord([52, 60, 67, 72], key)).toEqual({ symbol: 'C/E', roman: 'I6' });
    expect(nameChord([55, 59, 62, 65], key)).toEqual({ symbol: 'G7', roman: 'V7' });
    expect(nameChord([57, 64, 72, 76], key)).toEqual({ symbol: 'Am', roman: 'vi' });
    expect(nameChord([53, 60, 65, 69], { key: 'F' })).toEqual({ symbol: 'F', roman: 'I' });
  });
  it('catches parallel fifths', () => {
    const score: Score = fromText(`parts: S B\nS | d' :r' :- :- |\nB | f :s :- :- |`).score;
    const { issues } = analyse(score, buildScore(score));
    expect(issues.map((i) => i.code)).toContain('parallel-fifths');
  });
});

describe('triplets', () => {
  it('groups a third-beat bar as a tuplet', () => {
    const { score } = fromText(`parts: S\nS | d.r.m :f :s :l |`);
    const built = buildScore(score);
    const chunks = notateBar(score, built, 0, 0);
    expect(chunks.slice(0, 3).map((c) => [c.type, c.tuplet?.start, c.tuplet?.stop])).toEqual([
      ['eighth', true, false],
      ['eighth', false, false],
      ['eighth', false, true],
    ]);
    const [tune] = abcjs.parseOnly(toAbc(score, built, { layout: 'open', barsPerLine: 4 }));
    expect(tune.warnings ?? []).toEqual([]);
  });
});

describe('.cantor binary project format', () => {
  const { score } = fromText(SAMPLE_CHORAL_TEXT);

  it('encodes as an opaque CNTR binary bundle and round-trips score, mix, and pdf settings', async () => {
    const bytes = await encodeCantorFile({
      score,
      mix: { p0: { volume: 0.7, muted: false, solo: true } },
      pdf: { mode: 'solfa', density: 'compact', barsPerLine: 5 },
    });
    expect(isCantorBinary(bytes)).toBe(true);
    expect(String.fromCharCode(...bytes.slice(0, 4))).toBe('CNTR');
    // Not raw readable JSON
    expect(() => JSON.parse(new TextDecoder().decode(bytes))).toThrow();

    const decoded = await decodeCantorFile(bytes);
    expect(decoded.rawScore).toEqual(score);
    expect(decoded.mix).toEqual({ p0: { volume: 0.7, muted: false, solo: true } });
    expect(decoded.pdf).toEqual({ mode: 'solfa', density: 'compact', barsPerLine: 5 });
  });

  it('rejects corrupted bytes and non-Cantor files', async () => {
    const bytes = await encodeCantorFile({ score });
    const corrupted = bytes.slice();
    corrupted[corrupted.length - 1] ^= 0xff;
    await expect(decodeCantorFile(corrupted)).rejects.toThrow();

    const plain = new TextEncoder().encode(JSON.stringify(score));
    expect(isCantorBinary(plain)).toBe(false);
    await expect(decodeCantorFile(plain)).rejects.toThrow(/Not a valid \.cantor/);
  });
});

describe('composition id and slug', () => {
  it('assigns unique ids and readable collision-safe slugs to each new score', () => {
    const a = emptyScore({ title: 'Evening Hymn!' });
    const b = emptyScore({ title: 'Evening Hymn!' });
    expect(a.id).toMatch(/^[a-z0-9]{8}$/);
    expect(b.id).toMatch(/^[a-z0-9]{8}$/);
    expect(a.id).not.toBe(b.id);
    expect(a.slug).toBe(`evening-hymn-${a.id.slice(0, 6)}`);
    expect(b.slug).toBe(`evening-hymn-${b.id.slice(0, 6)}`);
    expect(a.slug).not.toBe(b.slug);
    expect(makeScoreSlug('   ', a.id)).toBe(`untitled-${a.id.slice(0, 6)}`);
  });
});
