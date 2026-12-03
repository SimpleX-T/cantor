import type { KeyName, Part, Score } from './types';

let counter = 0;
export const newId = () => `p${Date.now().toString(36)}${(counter++).toString(36)}`;

/** Generate a short, URL-safe unique composition ID (8 lowercase alphanumeric chars). */
export function newScoreId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  }
  const rand = Math.random().toString(36).slice(2, 6);
  const time = Date.now().toString(36).slice(-4);
  return `${time}${rand}`.padEnd(8, '0').slice(0, 8);
}

/** Build a readable, collision-safe slug from title + stable composition ID. */
export function makeScoreSlug(title: string, id: string): string {
  const base =
    title
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'untitled';
  const suffix = id.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 6) || '000000';
  return `${base}-${suffix}`;
}

type Preset = Omit<Part, 'id' | 'bars' | 'lyrics'>;

/**
 * Ranges are the comfortable amateur-choir ranges, not the extremes — a
 * warning means "check this", not "impossible".
 */
export const PART_PRESETS: Record<string, Preset> = {
  S: { name: 'Soprano', short: 'S', clef: 'treble', octaveShift: 0, range: [60, 81], instrument: 'choir_aahs' },
  A: { name: 'Alto', short: 'A', clef: 'treble', octaveShift: 0, range: [55, 76], instrument: 'choir_aahs' },
  T: { name: 'Tenor', short: 'T', clef: 'treble-8', octaveShift: -1, range: [48, 69], instrument: 'choir_aahs' },
  B: { name: 'Bass', short: 'B', clef: 'bass', octaveShift: -1, range: [40, 62], instrument: 'choir_aahs' },
  Bar: { name: 'Baritone', short: 'Bar', clef: 'bass', octaveShift: -1, range: [43, 65], instrument: 'choir_aahs' },
  Mz: { name: 'Mezzo', short: 'Mz', clef: 'treble', octaveShift: 0, range: [57, 77], instrument: 'choir_aahs' },
  Solo: { name: 'Solo', short: 'Solo', clef: 'treble', octaveShift: 0, range: [55, 81], instrument: 'voice_oohs' },
};

export interface EnsemblePreset {
  id: string;
  label: string;
  detail: string;
  parts: string[];
}

export const ENSEMBLE_PRESETS: EnsemblePreset[] = [
  { id: 'satb', label: 'SATB', detail: 'Mixed 4-part choir', parts: ['S', 'A', 'T', 'B'] },
  { id: 'ssa', label: 'SSA', detail: 'Upper voices', parts: ['S', 'Mz', 'A'] },
  { id: 'ttbb', label: 'TTBB', detail: 'Lower voices', parts: ['T', 'Bar', 'B'] },
  { id: 'solo', label: 'Solo', detail: 'Single melody line', parts: ['Solo'] },
];

export function makePart(code: string, barCount: number): Part {
  const preset = PART_PRESETS[code] ?? { ...PART_PRESETS.S, name: code, short: code };
  return {
    ...preset,
    id: newId(),
    bars: Array(barCount).fill(''),
    lyrics: Array(barCount).fill(''),
  };
}

export interface NewScoreOptions {
  id?: string;
  title?: string;
  composer?: string;
  key?: KeyName;
  beatsPerBar?: number;
  beatUnit?: 4 | 8;
  tempo?: number;
  parts?: string[];
  bars?: number;
}

export function emptyScore(opts: NewScoreOptions = {}): Score {
  const bars = opts.bars ?? 8;
  const partCodes = opts.parts?.length ? opts.parts : ['S', 'A', 'T', 'B'];
  const id = opts.id?.trim() || newScoreId();
  const title = opts.title?.trim() || 'Untitled';
  return {
    version: 1,
    id,
    slug: makeScoreSlug(title, id),
    title,
    composer: opts.composer?.trim() || '',
    key: opts.key ?? 'C',
    beatsPerBar: opts.beatsPerBar ?? 4,
    beatUnit: opts.beatUnit ?? 4,
    tempo: opts.tempo ?? 80,
    annotations: Array(bars).fill(''),
    parts: partCodes.map((c) => makePart(c, bars)),
  };
}
