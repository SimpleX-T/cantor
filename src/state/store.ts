import { create } from 'zustand';
import { analyse } from '../core/analysis';
import type { Analysis } from '../core/analysis';
import { formatBar } from '../core/parse';
import { barToModel, modelToBar, realignLyrics, setSyllable } from '../core/edit';
import type { BarModel } from '../core/edit';
import { emptyScore, makePart, makeScoreSlug, newScoreId, PART_PRESETS } from '../core/presets';
import type { NewScoreOptions } from '../core/presets';
import { barCount, buildScore } from '../core/timeline';
import type { BuiltScore } from '../core/timeline';
import type { KeyName, Part, Score } from '../core/types';

const LEGACY_STORAGE_KEY = 'cantor:score:v1';
const LIBRARY_KEY = 'cantor:library:v1';
const PREFS_KEY = 'cantor:prefs:v1';
const scoreStorageKey = (id: string) => `cantor:score:${id}`;

export type View = 'solfa' | 'staff' | 'split';

export interface Mix {
  volume: number; // 0..1
  muted: boolean;
  solo: boolean;
}

export interface Prefs {
  view: View;
  layout: 'open' | 'closed';
  barsPerLine: number;
  showChords: 'off' | 'symbol' | 'roman';
  metronome: boolean;
  countIn: boolean;
  insights: boolean;
  hearTyping: boolean;
}

export interface CellRef {
  part: number;
  bar: number;
  row: 'notes' | 'lyrics';
}

export interface ScoreSummary {
  id: string;
  slug: string;
  title: string;
  composer: string;
  key: KeyName;
  beatsPerBar: number;
  beatUnit: 4 | 8;
  parts: string[];
  barCount: number;
  updatedAt: number;
}

interface State {
  score: Score;
  built: BuiltScore;
  analysis: Analysis;
  library: ScoreSummary[];
  past: Score[];
  future: Score[];
  /** Coalesce rapid edits to the same field into one undo step. */
  lastEdit: { key: string; at: number } | null;
  mix: Record<string, Mix>;
  prefs: Prefs;
  focus: CellRef | null;
  /** Bar to start from when Play is pressed. */
  cursorBar: number;
  loop: { from: number; to: number } | null;

  setScore: (s: Score, opts?: { history?: boolean; coalesce?: string }) => void;
  update: (fn: (s: Score) => Score, coalesce?: string) => void;
  setBar: (part: number, bar: number, text: string) => void;
  setLyric: (part: number, bar: number, text: string) => void;
  setAnnotation: (bar: number, text: string) => void;
  /** Apply structured edits to one or more bars as a single undo step. */
  editBars: (edits: { part: number; bar: number; fn: (m: BarModel) => BarModel }[]) => void;
  setSyllableAt: (part: number, bar: number, onset: number, text: string) => void;
  tidyBar: (part: number, bar: number) => void;
  setMeta: (patch: Partial<Pick<Score, 'title' | 'composer' | 'key' | 'tempo' | 'beatsPerBar' | 'beatUnit'>>) => void;
  setPart: (index: number, patch: Partial<Part>) => void;
  addPart: (code: string) => void;
  removePart: (index: number) => void;
  movePart: (index: number, dir: -1 | 1) => void;
  addBars: (n: number) => void;
  insertBar: (at: number) => void;
  deleteBar: (at: number) => void;
  undo: () => void;
  redo: () => void;
  setMix: (partId: string, patch: Partial<Mix>) => void;
  setPrefs: (patch: Partial<Prefs>) => void;
  setFocus: (f: CellRef | null) => void;
  setCursorBar: (bar: number) => void;
  setLoop: (loop: { from: number; to: number } | null) => void;
  newScore: (opts?: NewScoreOptions) => Score;
  openScoreBySlug: (slugOrId: string) => Score | null;
  deleteScore: (id: string) => void;
}

const defaultPrefs: Prefs = {
  view: 'split',
  layout: 'open',
  barsPerLine: 4,
  showChords: 'symbol',
  metronome: false,
  countIn: false,
  insights: true,
  hearTyping: true,
};

function derive(score: Score) {
  const built = buildScore(score);
  return { built, analysis: analyse(score, built) };
}

/** Every part, and the annotation row, gets exactly barCount cells, plus valid id/slug. */
function normalise(score: Score): Score {
  const n = barCount(score);
  const pad = (a: string[]) => Array.from({ length: n }, (_, i) => a[i] ?? '');
  const id = score.id?.trim() || newScoreId();
  const title = score.title ?? 'Untitled';
  const slug = score.slug?.trim() || makeScoreSlug(title, id);
  return {
    ...score,
    id,
    slug,
    annotations: pad(score.annotations),
    parts: score.parts.map((p) => ({ ...p, bars: pad(p.bars), lyrics: pad(p.lyrics) })),
  };
}

function summarize(score: Score, updatedAt = Date.now()): ScoreSummary {
  return {
    id: score.id,
    slug: score.slug,
    title: score.title.trim() || 'Untitled',
    composer: score.composer.trim(),
    key: score.key,
    beatsPerBar: score.beatsPerBar,
    beatUnit: score.beatUnit,
    parts: score.parts.map((p) => p.short),
    barCount: barCount(score),
    updatedAt,
  };
}

export function validateScore(raw: unknown): Score | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as Partial<Score>;
  if (s.version !== 1 || !Array.isArray(s.parts) || typeof s.key !== 'string') return null;
  const ok = s.parts.every(
    (p) => p && typeof p.name === 'string' && Array.isArray(p.bars) && p.bars.every((b) => typeof b === 'string'),
  );
  if (!ok) return null;
  const base = emptyScore();
  const id = typeof s.id === 'string' && s.id.trim() ? s.id.trim() : base.id;
  const title = typeof s.title === 'string' ? s.title : base.title;
  const slug = typeof s.slug === 'string' && s.slug.trim() ? s.slug.trim() : makeScoreSlug(title, id);
  return normalise({
    ...base,
    ...s,
    id,
    slug,
    title,
    annotations: Array.isArray(s.annotations) ? s.annotations.map(String) : [],
    parts: s.parts.map((p) => ({ ...makePart(p.short || 'S', p.bars.length), ...p, lyrics: Array.isArray(p.lyrics) ? p.lyrics : [] })),
  } as Score);
}

function readLibrary(): ScoreSummary[] {
  try {
    const raw = localStorage.getItem(LIBRARY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.filter((x) => x && typeof x.id === 'string' && typeof x.slug === 'string');
      }
    }
  } catch {
    /* ignore */
  }
  return [];
}

function writeLibrary(list: ScoreSummary[]) {
  try {
    localStorage.setItem(LIBRARY_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

function persistScoreToStorage(score: Score): ScoreSummary[] {
  try {
    localStorage.setItem(scoreStorageKey(score.id), JSON.stringify(score));
  } catch {
    /* ignore quota / private mode */
  }
  const existing = readLibrary();
  const next = [summarize(score), ...existing.filter((x) => x.id !== score.id)];
  writeLibrary(next);
  return next;
}

function readStoredScore(id: string): Score | null {
  try {
    const raw = localStorage.getItem(scoreStorageKey(id));
    if (raw) return validateScore(JSON.parse(raw));
  } catch {
    /* ignore */
  }
  return null;
}

function migrateLegacyAndLoadLibrary(): ScoreSummary[] {
  let lib = readLibrary();
  if (lib.length > 0) return lib;
  try {
    const raw = localStorage.getItem(LEGACY_STORAGE_KEY);
    if (raw) {
      const legacy = validateScore(JSON.parse(raw));
      if (legacy) {
        const isOldDemo = legacy.title.trim() === 'Lord Have Mercy' && legacy.composer.trim() === 'devtochukwu';
        const hasNotes = legacy.parts.some((p) => p.bars.some((b) => b.trim().length > 0));
        if (!isOldDemo && (hasNotes || (legacy.title.trim() && legacy.title.trim() !== 'Untitled'))) {
          lib = persistScoreToStorage(legacy);
        }
      }
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    /* ignore */
  }
  return lib;
}

function loadPrefs(): Prefs {
  const narrow = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 1180px)').matches;
  const phone = typeof window !== 'undefined' && window.matchMedia?.('(max-width: 720px)').matches;
  const base: Prefs = {
    ...defaultPrefs,
    ...(narrow ? { insights: false } : {}),
    ...(phone ? { view: 'solfa' as const } : {}),
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return { ...base, ...JSON.parse(raw) };
  } catch {
    /* ignore */
  }
  return base;
}

const initialLibrary = migrateLegacyAndLoadLibrary();
const initialScore = (initialLibrary[0] && readStoredScore(initialLibrary[0].id)) || normalise(emptyScore());

const replaceAt = <T,>(arr: T[], i: number, v: T) => arr.map((x, k) => (k === i ? v : x));

export const useStore = create<State>((set, get) => {
  const commit: State['setScore'] = (next, opts = {}) => {
    const { history = true, coalesce } = opts;
    const st = get();
    const normalised = normalise(next);
    const sameDoc = normalised.id === st.score.id;
    const now = Date.now();
    const merge = sameDoc && coalesce && st.lastEdit?.key === coalesce && now - st.lastEdit.at < 1500;
    const library = sameDoc ? st.library : persistScoreToStorage(normalised);
    set({
      score: normalised,
      ...derive(normalised),
      library,
      past: !sameDoc ? [] : history && !merge ? [...st.past.slice(-199), st.score] : st.past,
      future: !sameDoc || history ? [] : st.future,
      lastEdit: coalesce ? { key: coalesce, at: now } : null,
    });
  };

  return {
    score: initialScore,
    ...derive(initialScore),
    library: initialLibrary,
    past: [],
    future: [],
    lastEdit: null,
    mix: {},
    prefs: loadPrefs(),
    focus: null,
    cursorBar: 0,
    loop: null,

    setScore: commit,
    update: (fn, coalesce) => commit(fn(get().score), { coalesce }),

    setBar: (pi, bar, text) =>
      get().update(
        (s) => ({ ...s, parts: replaceAt(s.parts, pi, { ...s.parts[pi], bars: replaceAt(s.parts[pi].bars, bar, text) }) }),
        `bar:${pi}:${bar}`,
      ),
    setLyric: (pi, bar, text) =>
      get().update(
        (s) => ({ ...s, parts: replaceAt(s.parts, pi, { ...s.parts[pi], lyrics: replaceAt(s.parts[pi].lyrics, bar, text) }) }),
        `lyr:${pi}:${bar}`,
      ),
    editBars: (edits) => {
      const s = get().score;
      let changed = false;
      const parts = s.parts.map((p, pi) => {
        const mine = edits.filter((e) => e.part === pi);
        if (!mine.length) return p;
        const bars = p.bars.slice();
        const lyrics = p.lyrics.slice();
        for (const e of mine) {
          const before = barToModel(bars[e.bar] ?? '', s.beatsPerBar);
          const after = e.fn(before);
          const text = modelToBar(after);
          if (text === (bars[e.bar] ?? '')) continue;
          changed = true;
          bars[e.bar] = text;
          lyrics[e.bar] = realignLyrics(before, after, lyrics[e.bar] ?? '');
        }
        return { ...p, bars, lyrics };
      });
      if (changed) commit({ ...s, parts });
    },
    setSyllableAt: (pi, bar, onset, text) =>
      get().update(
        (s) => ({
          ...s,
          parts: replaceAt(s.parts, pi, { ...s.parts[pi], lyrics: replaceAt(s.parts[pi].lyrics, bar, setSyllable(s.parts[pi].lyrics[bar] ?? '', onset, text)) }),
        }),
        `syl:${pi}:${bar}:${onset}`,
      ),
    setAnnotation: (bar, text) => get().update((s) => ({ ...s, annotations: replaceAt(s.annotations, bar, text) }), `ann:${bar}`),
    tidyBar: (pi, bar) => {
      const s = get().score;
      const cur = s.parts[pi].bars[bar];
      const tidy = formatBar(cur, s.beatsPerBar);
      if (tidy !== cur) commit({ ...s, parts: replaceAt(s.parts, pi, { ...s.parts[pi], bars: replaceAt(s.parts[pi].bars, bar, tidy) }) }, { coalesce: `bar:${pi}:${bar}` });
    },
    setMeta: (patch) =>
      get().update((s) => {
        const nextTitle = patch.title !== undefined ? patch.title : s.title;
        return {
          ...s,
          ...patch,
          ...(patch.title !== undefined ? { slug: makeScoreSlug(nextTitle, s.id) } : {}),
        };
      }, `meta:${Object.keys(patch).join()}`),
    setPart: (i, patch) => get().update((s) => ({ ...s, parts: replaceAt(s.parts, i, { ...s.parts[i], ...patch }) })),
    addPart: (code) =>
      get().update((s) => ({ ...s, parts: [...s.parts, makePart(PART_PRESETS[code] ? code : 'S', barCount(s))] })),
    removePart: (i) => get().update((s) => (s.parts.length <= 1 ? s : { ...s, parts: s.parts.filter((_, k) => k !== i) })),
    movePart: (i, dir) =>
      get().update((s) => {
        const j = i + dir;
        if (j < 0 || j >= s.parts.length) return s;
        const parts = s.parts.slice();
        [parts[i], parts[j]] = [parts[j], parts[i]];
        return { ...s, parts };
      }),
    addBars: (n) =>
      get().update((s) => {
        const total = barCount(s) + n;
        const grow = (a: string[]) => Array.from({ length: total }, (_, i) => a[i] ?? '');
        return { ...s, annotations: grow(s.annotations), parts: s.parts.map((p) => ({ ...p, bars: grow(p.bars), lyrics: grow(p.lyrics) })) };
      }),
    insertBar: (at) =>
      get().update((s) => {
        const ins = (a: string[]) => [...a.slice(0, at), '', ...a.slice(at)];
        return { ...s, annotations: ins(s.annotations), parts: s.parts.map((p) => ({ ...p, bars: ins(p.bars), lyrics: ins(p.lyrics) })) };
      }),
    deleteBar: (at) =>
      get().update((s) => {
        if (barCount(s) <= 1) return s;
        const del = (a: string[]) => a.filter((_, i) => i !== at);
        return { ...s, annotations: del(s.annotations), parts: s.parts.map((p) => ({ ...p, bars: del(p.bars), lyrics: del(p.lyrics) })) };
      }),

    undo: () => {
      const { past, score, future } = get();
      if (!past.length) return;
      const prev = past[past.length - 1];
      set({ score: prev, ...derive(prev), past: past.slice(0, -1), future: [score, ...future], lastEdit: null });
    },
    redo: () => {
      const { past, score, future } = get();
      if (!future.length) return;
      const next = future[0];
      set({ score: next, ...derive(next), past: [...past, score], future: future.slice(1), lastEdit: null });
    },

    setMix: (id, patch) => {
      const cur = get().mix[id] ?? { volume: 0.8, muted: false, solo: false };
      set({ mix: { ...get().mix, [id]: { ...cur, ...patch } } });
    },
    setPrefs: (patch) => {
      const prefs = { ...get().prefs, ...patch };
      set({ prefs });
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      } catch {
        /* ignore */
      }
    },
    setFocus: (focus) => set({ focus, ...(focus ? { cursorBar: focus.bar } : {}) }),
    setCursorBar: (cursorBar) => set({ cursorBar }),
    setLoop: (loop) => set({ loop }),

    newScore: (opts) => {
      const created = normalise(emptyScore(opts));
      const library = persistScoreToStorage(created);
      set({
        score: created,
        ...derive(created),
        library,
        past: [],
        future: [],
        lastEdit: null,
        cursorBar: 0,
        loop: null,
      });
      return created;
    },

    openScoreBySlug: (slugOrId) => {
      const needle = slugOrId.trim().toLowerCase();
      if (!needle) return null;
      const lib = get().library;
      const tail = needle.split('-').pop() ?? '';
      const entry =
        lib.find((x) => x.slug.toLowerCase() === needle || x.id.toLowerCase() === needle) ??
        (tail.length >= 6 ? lib.find((x) => x.id.toLowerCase().startsWith(tail)) : undefined);
      if (!entry) return null;
      const loaded = readStoredScore(entry.id);
      if (!loaded) return null;
      set({
        score: loaded,
        ...derive(loaded),
        past: [],
        future: [],
        lastEdit: null,
        cursorBar: 0,
        loop: null,
      });
      return loaded;
    },

    deleteScore: (id) => {
      try {
        localStorage.removeItem(scoreStorageKey(id));
      } catch {
        /* ignore */
      }
      const nextLib = get().library.filter((x) => x.id !== id);
      writeLibrary(nextLib);
      set({ library: nextLib });
    },
  };
});

export const mixFor = (mix: Record<string, Mix>, id: string): Mix => mix[id] ?? { volume: 0.8, muted: false, solo: false };

// Autosave active score to its per-composition slot (debounced).
let saveTimer: ReturnType<typeof setTimeout> | undefined;
useStore.subscribe((st, prev) => {
  if (st.score === prev.score) return;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const cur = useStore.getState().score;
    const library = persistScoreToStorage(cur);
    useStore.setState({ library });
  }, 350);
});

export type { KeyName };
