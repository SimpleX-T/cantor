import { makePart, makeScoreSlug, newScoreId } from './presets';
import { KEY_NAMES } from './types';
import type { KeyName, Score } from './types';
import { barCount } from './timeline';

/**
 * Plain-text score format — quick to type, diff-friendly, pasteable.
 *
 *   title: Lord Have Mercy
 *   key: C
 *   time: 4/4
 *   tempo: 72
 *   parts: S A T B
 *
 *   @  |      | Refrain          ← text above bars
 *   S  | d :r :m :f | s :- :- :- ← notes, one cell per bar
 *   S~ | Lord have mer- | cy     ← lyrics for the line above
 *
 * Repeating a label appends more bars, so a piece can be written in systems.
 */

const HEADER = /^(title|composer|key|time|tempo|parts)\s*:\s*(.*)$/i;
const LINE = /^([A-Za-z][A-Za-z0-9]*|@)(~?)\s*:?\s*(\|.*)$/;

export interface TextParseResult {
  score: Score;
  errors: { line: number; message: string }[];
}

function splitCells(s: string): string[] {
  const cells = s.split('|');
  if (cells.length && cells[0].trim() === '') cells.shift();
  if (cells.length && cells[cells.length - 1].trim() === '') cells.pop();
  return cells.map((c) => c.trim());
}

export function fromText(src: string): TextParseResult {
  const errors: { line: number; message: string }[] = [];
  const meta = { title: 'Untitled', composer: '', key: 'C' as KeyName, beatsPerBar: 4, beatUnit: 4 as 4 | 8, tempo: 80 };
  let order: string[] = [];
  const notes = new Map<string, string[]>();
  const words = new Map<string, string[]>();
  const annotations: string[] = [];

  // A "system" is one block of lines (separated by a blank line). Every
  // line in it starts at the same bar, even if trailing cells are empty.
  let systemStart = 0;
  const seenInSystem = new Set<string>();
  const maxLen = () => Math.max(0, ...[...notes.values()].map((v) => v.length));
  const newSystem = () => {
    systemStart = maxLen();
    seenInSystem.clear();
  };
  const place = (arr: string[], cells: string[]) => {
    while (arr.length < systemStart) arr.push('');
    cells.forEach((c, i) => (arr[systemStart + i] = c));
  };

  src.split(/\r?\n/).forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) {
      if (seenInSystem.size) newSystem();
      return;
    }
    if (line.startsWith('#')) return;
    const h = HEADER.exec(line);
    if (h) {
      const [, k, v] = h;
      const key = k.toLowerCase();
      if (key === 'title') meta.title = v.trim();
      else if (key === 'composer') meta.composer = v.trim();
      else if (key === 'key') {
        const norm = v.trim().replace('♭', 'b').replace('♯', '#');
        const found = KEY_NAMES.find((n) => n.toLowerCase() === norm.toLowerCase());
        if (found) meta.key = found;
        else errors.push({ line: idx + 1, message: `Unknown key “${v.trim()}”.` });
      } else if (key === 'time') {
        const m = /^(\d+)\s*\/\s*(4|8)$/.exec(v.trim());
        if (m) {
          meta.beatsPerBar = Number(m[1]);
          meta.beatUnit = Number(m[2]) as 4 | 8;
        } else errors.push({ line: idx + 1, message: 'Time must look like 4/4, 3/4 or 6/8.' });
      } else if (key === 'tempo') {
        const t = Number(v);
        if (t >= 20 && t <= 300) meta.tempo = t;
        else errors.push({ line: idx + 1, message: 'Tempo must be between 20 and 300.' });
      } else if (key === 'parts') order = v.trim().split(/\s+/).filter(Boolean);
      return;
    }
    const m = LINE.exec(line);
    if (!m) {
      errors.push({ line: idx + 1, message: 'Expected “label | bar | bar …”.' });
      return;
    }
    const [, label, tilde, rest] = m;
    const cells = splitCells(rest);
    const key = `${label}${tilde}`;
    if (seenInSystem.has(key)) newSystem(); // same label twice: next system
    seenInSystem.add(key);
    if (label === '@') {
      place(annotations, cells);
      return;
    }
    if (!order.includes(label)) order.push(label);
    const target = tilde ? words : notes;
    const arr = target.get(label) ?? [];
    place(arr, cells);
    target.set(label, arr);
  });

  const bars = Math.max(1, annotations.length, ...[...notes.values()].map((v) => v.length));
  const parts = order.map((code) => {
    const p = makePart(code, bars);
    const n = notes.get(code) ?? [];
    const w = words.get(code) ?? [];
    p.bars = Array.from({ length: bars }, (_, i) => n[i] ?? '');
    p.lyrics = Array.from({ length: bars }, (_, i) => w[i] ?? '');
    return p;
  });

  const id = newScoreId();
  return {
    score: {
      version: 1,
      id,
      slug: makeScoreSlug(meta.title, id),
      ...meta,
      annotations: Array.from({ length: bars }, (_, i) => annotations[i] ?? ''),
      parts,
    },
    errors,
  };
}

export function toText(score: Score, barsPerLine = 4): string {
  const bars = barCount(score);
  const out = [
    `title: ${score.title}`,
    ...(score.composer ? [`composer: ${score.composer}`] : []),
    `key: ${score.key}`,
    `time: ${score.beatsPerBar}/${score.beatUnit}`,
    `tempo: ${score.tempo}`,
    `parts: ${score.parts.map((p) => p.short).join(' ')}`,
  ];
  const width = Math.max(2, ...score.parts.map((p) => p.short.length + 1));
  const row = (label: string, cells: string[]) => `${label.padEnd(width)} | ${cells.join(' | ')} |`;
  for (let s = 0; s < bars; s += barsPerLine) {
    const range = (arr: string[]) => Array.from({ length: Math.min(barsPerLine, bars - s) }, (_, i) => arr[s + i] ?? '');
    out.push('');
    if (range(score.annotations).some(Boolean)) out.push(row('@', range(score.annotations)));
    for (const p of score.parts) {
      out.push(row(p.short, range(p.bars)));
      if (range(p.lyrics).some(Boolean)) out.push(row(`${p.short}~`, range(p.lyrics)));
    }
  }
  return out.join('\n') + '\n';
}
