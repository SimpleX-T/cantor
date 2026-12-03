import { engine } from '../../audio/engine';
import {
  alterNote,
  barToModel,
  defaultOctave,
  divideBeat,
  flatRefs,
  lyricTokens,
  makeNote,
  nearestOctave,
  onsetIndex,
  refAt,
  setTok,
  shiftOctave,
  tokStart,
} from '../../core/edit';
import type { BarModel, Division, TokInput } from '../../core/edit';
import { solfaToMidi } from '../../core/pitch';
import type { SolfaNote } from '../../core/types';
import { sameSlot, useSel } from '../../state/selection';
import type { SlotRef } from '../../state/selection';
import { useStore } from '../../state/store';

const doc = () => useStore.getState();
const sel = () => useSel.getState();

export function modelAt(part: number, bar: number): BarModel {
  const s = doc().score;
  return barToModel(s.parts[part]?.bars[bar] ?? '', s.beatsPerBar);
}

export function tokAt(r: SlotRef) {
  return modelAt(r.part, r.bar)[r.beat]?.[r.idx];
}

/** Every slot of a part in playing order. */
function partSlots(part: number): SlotRef[] {
  const out: SlotRef[] = [];
  for (let bar = 0; bar < doc().built.barCount; bar++) {
    for (const r of flatRefs(modelAt(part, bar))) out.push({ part, bar, ...r });
  }
  return out;
}

function neighbour(r: SlotRef, dir: 1 | -1): SlotRef | null {
  const m = modelAt(r.part, r.bar);
  const flat = flatRefs(m);
  const i = flat.findIndex((x) => x.beat === r.beat && x.idx === r.idx);
  const j = i + dir;
  if (j >= 0 && j < flat.length) return { part: r.part, bar: r.bar, ...flat[j] };
  const bar = r.bar + dir;
  if (bar < 0 || bar >= doc().built.barCount) return null;
  const nf = flatRefs(modelAt(r.part, bar));
  return { part: r.part, bar, ...nf[dir === 1 ? 0 : nf.length - 1] };
}

/** The last note at or before a slot in the same part (for octave choice). */
function previousNote(r: SlotRef): SolfaNote | null {
  let cur: SlotRef | null = neighbour(r, -1);
  let guard = 0;
  while (cur && guard++ < 2000) {
    const t = tokAt(cur);
    if (t?.kind === 'note') return t.note;
    cur = neighbour(cur, -1);
  }
  return null;
}

function audition(part: number, note: SolfaNote) {
  const st = doc();
  if (!st.prefs.hearTyping) return;
  const p = st.score.parts[part];
  engine.syncParts(st.score).then(() => {
    engine.applyMix(st.score, st.mix);
    engine.audition(p.id, [solfaToMidi(note, st.score.key, p.octaveShift)]);
  });
}

function put(r: SlotRef, tok: TokInput) {
  doc().editBars([{ part: r.part, bar: r.bar, fn: (m) => setTok(m, r, tok) }]);
}

function go(r: SlotRef | null) {
  if (r) sel().select(r);
}

/* ---------- note entry ---------- */

export function enterNote(degree: number) {
  const r = sel().cursor;
  if (!r) return;
  const cur = tokAt(r);
  const st = doc();
  const part = st.score.parts[r.part];
  let octave: number;
  if (cur?.kind === 'note') octave = nearestOctave(degree, cur.note);
  else {
    const prev = previousNote(r);
    octave = prev ? nearestOctave(degree, prev) : defaultOctave(degree, part, st.score.key);
  }
  const note = makeNote(degree, octave);
  put(r, { kind: 'note', note });
  audition(r.part, note);
  go(neighbour(r, 1) ?? r);
}

export function enterHold() {
  const r = sel().cursor;
  if (!r) return;
  put(r, { kind: 'hold' });
  go(neighbour(r, 1) ?? r);
}

/** Clear selected slots to rests. `back` moves the cursor left (Backspace). */
export function clearSlots(back = false) {
  const { selected, cursor } = sel();
  if (!selected.length) return;
  doc().editBars(groupByBar(selected).map(({ part, bar, refs }) => ({
    part,
    bar,
    fn: (m) => refs.reduce((acc, r) => setTok(acc, r, { kind: 'rest' }), m),
  })));
  if (back && cursor && selected.length === 1) go(neighbour(cursor, -1) ?? cursor);
}

function groupByBar(refs: SlotRef[]) {
  const map = new Map<string, { part: number; bar: number; refs: SlotRef[] }>();
  for (const r of refs) {
    const k = `${r.part}:${r.bar}`;
    const g = map.get(k) ?? { part: r.part, bar: r.bar, refs: [] };
    g.refs.push(r);
    map.set(k, g);
  }
  return [...map.values()];
}

export function octave(by: 1 | -1) {
  const { selected } = sel();
  doc().editBars(groupByBar(selected).map(({ part, bar, refs }) => ({ part, bar, fn: (m) => shiftOctave(m, refs, by) })));
  const c = sel().cursor;
  const t = c && tokAt(c);
  if (c && t?.kind === 'note') audition(c.part, t.note);
}

export function alter(a: -1 | 0 | 1): boolean {
  const { selected } = sel();
  let ok = true;
  doc().editBars(
    groupByBar(selected).map(({ part, bar, refs }) => ({
      part,
      bar,
      fn: (m) =>
        refs.reduce((acc, r) => {
          const t = acc[r.beat]?.[r.idx];
          if (t?.kind !== 'note') return acc;
          const n = alterNote(t.note, a);
          if (!n) {
            ok = false;
            return acc;
          }
          return setTok(acc, r, { kind: 'note', note: n });
        }, m),
    })),
  );
  return ok;
}

export function divide(division: Division) {
  const { selected, cursor } = sel();
  const beats = new Map<string, SlotRef>();
  for (const r of selected) beats.set(`${r.part}:${r.bar}:${r.beat}`, r);
  doc().editBars(
    [...beats.values()].map((r) => ({ part: r.part, bar: r.bar, fn: (m) => divideBeat(m, r.beat, division) })),
  );
  if (cursor) go({ ...cursor, idx: 0 });
}

/* ---------- navigation ---------- */

export function move(dir: 1 | -1, extend = false) {
  const { cursor, anchor } = sel();
  if (!cursor) return;
  const next = neighbour(cursor, dir);
  if (!next) return;
  if (!extend) return go(next);
  // Range within one part, from anchor to the new cursor.
  const a = anchor && anchor.part === next.part ? anchor : cursor;
  const slots = partSlots(next.part);
  const i = slots.findIndex((s) => sameSlot(s, a));
  const j = slots.findIndex((s) => sameSlot(s, next));
  const [lo, hi] = i <= j ? [i, j] : [j, i];
  sel().setSelection(next, slots.slice(lo, hi + 1), a);
}

export function rangeTo(target: SlotRef) {
  const { anchor } = sel();
  if (!anchor || anchor.part !== target.part) return sel().select(target);
  const slots = partSlots(target.part);
  const i = slots.findIndex((s) => sameSlot(s, anchor));
  const j = slots.findIndex((s) => sameSlot(s, target));
  const [lo, hi] = i <= j ? [i, j] : [j, i];
  sel().setSelection(target, slots.slice(lo, hi + 1), anchor);
}

/** Move to the part above/below, landing on the slot sounding at the same time. */
export function movePart(dir: 1 | -1) {
  const { cursor } = sel();
  if (!cursor) return;
  const part = cursor.part + dir;
  if (part < 0 || part >= doc().score.parts.length) return;
  const tick = tokStart(modelAt(cursor.part, cursor.bar), cursor);
  const m = modelAt(part, cursor.bar);
  go({ part, bar: cursor.bar, ...refAt(m, tick) });
}

export function nextBar(dir: 1 | -1) {
  const { cursor } = sel();
  if (!cursor) return;
  const bar = cursor.bar + dir;
  if (bar < 0) return;
  if (bar >= doc().built.barCount) doc().addBars(doc().prefs.barsPerLine);
  go({ part: cursor.part, bar, beat: 0, idx: 0 });
}

/* ---------- lyrics ---------- */

export function syllableOf(r: SlotRef): string {
  const m = modelAt(r.part, r.bar);
  const i = onsetIndex(m, r);
  if (i < 0) return '';
  return lyricTokens(doc().score.parts[r.part]?.lyrics[r.bar] ?? '')[i] ?? '';
}

export function commitSyllable(r: SlotRef, text: string) {
  const i = onsetIndex(modelAt(r.part, r.bar), r);
  if (i < 0) return;
  const t = text.trim().replace(/\s+/g, '');
  doc().setSyllableAt(r.part, r.bar, i, t === '' ? '*' : t);
}

/** Next/previous note (not hold/rest) in the part — where the next syllable goes. */
export function neighbourNote(r: SlotRef, dir: 1 | -1): SlotRef | null {
  let cur = neighbour(r, dir);
  let guard = 0;
  while (cur && guard++ < 2000) {
    if (tokAt(cur)?.kind === 'note') return cur;
    cur = neighbour(cur, dir);
  }
  return null;
}

export function startLyric(r?: SlotRef) {
  let target = r ?? sel().cursor;
  if (!target) return;
  if (tokAt(target)?.kind !== 'note') target = neighbourNote(target, 1);
  if (!target) return;
  sel().select(target);
  sel().editLyric(target);
}

/** Select the slot sounding at a tick offset of a bar and bring it into view. */
export function revealSlot(part: number, bar: number, tick = 0) {
  const m = modelAt(part, bar);
  if (!m.length) return;
  sel().select({ part, bar, ...refAt(m, tick) });
  document
    .querySelector(`.bar[data-at="${part}:${bar}"]`)
    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  document.querySelector<HTMLElement>('.sheet')?.focus({ preventScroll: true });
}
