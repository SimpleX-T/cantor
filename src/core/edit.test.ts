import { describe, expect, it } from 'vitest';
import {
  alterNote,
  barToModel,
  defaultOctave,
  divideBeat,
  lyricTokens,
  makeNote,
  modelToBar,
  nearestOctave,
  realignLyrics,
  setSyllable,
  setTok,
  shiftOctave,
} from './edit';
import { parseBar } from './parse';
import { PART_PRESETS } from './presets';

const rt = (s: string) => modelToBar(barToModel(s, 4));

describe('bar model round trip', () => {
  it.each([
    "d' :- :m' :m'",
    "- :- :m' :s'",
    'd.r :m :f :s',
    'd.r.m :- :- :-',
    'd.r.m.f :s :l :t',
    'd.,r :m :f :s',
    "d.r,m :f :s :l",
    "d,r.m :f :s :l",
    "s, :- :s,.l, :t,",
    'fe :ta :de :ma',
  ])('%s', (src) => {
    expect(parseBar(rt(src), 4).slots).toEqual(
      parseBar(src, 4).slots.map((s) => ({ ...s, from: expect.any(Number), to: expect.any(Number) })),
    );
  });
  it('turns an empty cell into four rests and back', () => {
    const m = barToModel('', 4);
    expect(m.map((b) => b.map((t) => t.kind))).toEqual([['rest'], ['rest'], ['rest'], ['rest']]);
    expect(modelToBar(m)).toBe('');
  });
  it('keeps low-octave notes apart from quarter separators', () => {
    const m = barToModel('d,r.m,f :- :- :-', 4);
    const low = setTok(m, { beat: 0, idx: 1 }, { kind: 'note', note: makeNote(4, -1) });
    const withRest = setTok(low, { beat: 0, idx: 2 }, { kind: 'rest' });
    const text = modelToBar(withRest);
    const slots = parseBar(text, 4).slots;
    expect(parseBar(text, 4).errors).toEqual([]);
    expect(slots[1].note).toMatchObject({ degree: 4, octave: -1 });
    expect(slots[2].kind).toBe('rest');
  });
});

describe('editing', () => {
  it('replaces a note in place (l → s)', () => {
    const m = barToModel("l :- :s :f", 4);
    const out = setTok(m, { beat: 0, idx: 0 }, { kind: 'note', note: makeNote(4, nearestOctave(4, m[0][0].kind === 'note' ? m[0][0].note : makeNote(0, 0))) });
    expect(modelToBar(out)).toBe('s :- :s :f');
  });
  it('chooses the nearest octave', () => {
    expect(nearestOctave(6, makeNote(0, 1))).toBe(0); // t below d'
    expect(nearestOctave(2, makeNote(0, 1))).toBe(1); // m' above d'
    expect(nearestOctave(4, makeNote(5, 0))).toBe(0); // s next to l
    expect(nearestOctave(0, makeNote(6, 0))).toBe(1); // d' above t
  });
  it('gives each part a sensible starting octave', () => {
    expect(defaultOctave(0, PART_PRESETS.S, 'C')).toBe(1); // C5 mid-soprano
    expect(defaultOctave(0, PART_PRESETS.B, 'C')).toBe(0); // written d, sounds C3
  });
  it('shifts several notes by an octave, leaving holds alone', () => {
    const m = barToModel("d :- :m :s", 4);
    const out = shiftOctave(m, [{ beat: 0, idx: 0 }, { beat: 1, idx: 0 }, { beat: 3, idx: 0 }], 1);
    expect(modelToBar(out)).toBe("d' :- :m :s'");
  });
  it('only sharpens/flattens where Curwen has a name', () => {
    expect(alterNote(makeNote(3, 0), 1)?.syllable).toBe('fe');
    expect(alterNote(makeNote(6, 0), -1)?.syllable).toBe('ta');
    expect(alterNote(makeNote(2, 0), 1)).toBeNull();
  });
  it('splits a beat without changing the sound', () => {
    const m = barToModel('d :r :m :f', 4);
    expect(modelToBar(divideBeat(m, 0, 'half'))).toBe('d.- :r :m :f');
    expect(modelToBar(divideBeat(m, 1, 'third'))).toBe('d :r.-.- :m :f');
    expect(modelToBar(divideBeat(divideBeat(m, 0, 'half'), 0, 'whole'))).toBe('d :r :m :f');
  });
});

describe('lyrics stay on their notes', () => {
  it('tokenises one syllable per onset', () => {
    expect(lyricTokens('Lord have mer-cy oh _')).toEqual(['Lord', 'have', 'mer-', 'cy', 'oh', '_']);
  });
  it('sets a syllable by note index, padding blanks', () => {
    expect(setSyllable('Lord', 2, 'mer-')).toBe('Lord * mer-');
    expect(setSyllable('Lord have mer-', 1, '')).toBe('Lord * mer-');
  });
  it('drops a syllable when its note becomes a hold', () => {
    const before = barToModel("d' :- :m' :m'", 4);
    const after = setTok(before, { beat: 2, idx: 0 }, { kind: 'hold' });
    expect(realignLyrics(before, after, 'Lord have mer-')).toBe('Lord mer-');
  });
  it('gives a new note an empty slot instead of stealing the next word', () => {
    const before = barToModel("d' :- :m' :m'", 4);
    const after = setTok(before, { beat: 1, idx: 0 }, { kind: 'note', note: makeNote(6, 0) });
    expect(realignLyrics(before, after, 'Lord have mer-')).toBe('Lord * have mer-');
  });
});
