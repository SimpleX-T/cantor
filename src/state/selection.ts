import { create } from 'zustand';

/** A token slot in the score: part, bar, beat, index within the beat. */
export interface SlotRef {
  part: number;
  bar: number;
  beat: number;
  idx: number;
}

export const sameSlot = (a: SlotRef, b: SlotRef) =>
  a.part === b.part && a.bar === b.bar && a.beat === b.beat && a.idx === b.idx;

export const slotKey = (r: SlotRef) => `${r.part}:${r.bar}:${r.beat}:${r.idx}`;

interface SelState {
  /** Where typing goes. Always part of `selected` when set. */
  cursor: SlotRef | null;
  /** Range start for shift-selection. */
  anchor: SlotRef | null;
  selected: SlotRef[];
  /** Syllable being edited: the note's slot. */
  lyric: SlotRef | null;
  select: (r: SlotRef, mode?: 'replace' | 'toggle') => void;
  setSelection: (cursor: SlotRef, selected: SlotRef[], anchor?: SlotRef) => void;
  clear: () => void;
  editLyric: (r: SlotRef | null) => void;
}

/** Selection lives outside the document store: it isn't part of undo history. */
export const useSel = create<SelState>((set, get) => ({
  cursor: null,
  anchor: null,
  selected: [],
  lyric: null,
  select: (r, mode = 'replace') => {
    if (mode === 'toggle') {
      const has = get().selected.some((s) => sameSlot(s, r));
      const selected = has ? get().selected.filter((s) => !sameSlot(s, r)) : [...get().selected, r];
      set({ selected, cursor: r, anchor: r });
    } else set({ selected: [r], cursor: r, anchor: r, lyric: null });
  },
  setSelection: (cursor, selected, anchor) => set({ cursor, selected, anchor: anchor ?? get().anchor ?? cursor }),
  clear: () => set({ cursor: null, anchor: null, selected: [], lyric: null }),
  editLyric: (lyric) => set({ lyric }),
}));
