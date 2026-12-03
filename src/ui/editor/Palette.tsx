import { useState } from 'react';
import { divisionOf } from '../../core/edit';
import { useSel } from '../../state/selection';
import { useStore } from '../../state/store';
import { alter, clearSlots, divide, enterHold, enterNote, modelAt, octave, startLyric, tokAt } from './commands';

const NOTES = ['d', 'r', 'm', 'f', 's', 'l', 't'];

/**
 * Everything the keyboard does, as buttons — so nobody has to know the
 * symbols. Keyboard hints are shown on hover.
 */
export function Palette() {
  const cursor = useSel((s) => s.cursor);
  const count = useSel((s) => s.selected.length);
  const parts = useStore((s) => s.score.parts);
  useStore((s) => s.score); // re-render when the bar under the cursor changes
  const [flash, setFlash] = useState<string | null>(null);

  const tok = cursor ? tokAt(cursor) : undefined;
  const beatDiv = cursor ? divisionOf(modelAt(cursor.part, cursor.bar)[cursor.beat] ?? []) : null;
  const off = !cursor;

  const say = (msg: string) => {
    setFlash(msg);
    setTimeout(() => setFlash(null), 2200);
  };

  return (
    <div className="palette" data-tour="palette" role="toolbar" aria-label="Note palette" onPointerDown={(e) => e.preventDefault()}>
      <div className="pal-group" data-tour="pal-notes">
        {NOTES.map((n, i) => (
          <button key={n} className="pal-note" disabled={off} onClick={() => enterNote(i)} title={`${n} — type ${n}`} data-on={tok?.kind === 'note' && tok.note.degree === i && tok.note.alter === 0 ? true : undefined}>
            {n}
          </button>
        ))}
      </div>

      <div className="pal-group">
        <button disabled={off} onClick={() => octave(1)} title="Octave up — type ' (or Alt ↑)">
          <span className="pal-ico">d<sup>′</sup></span>
          <span className="pal-cap">up</span>
        </button>
        <button disabled={off} onClick={() => octave(-1)} title="Octave down — type , (or Alt ↓)">
          <span className="pal-ico">d<sub>‚</sub></span>
          <span className="pal-cap">down</span>
        </button>
      </div>

      <div className="pal-group">
        <button disabled={off} onClick={() => !alter(1) && say('That note has no sharpened name in sol-fa (try fe, se, de, re, le).')} title="Sharpen — type #">
          ♯
        </button>
        <button disabled={off} onClick={() => !alter(-1) && say('That note has no flattened name in sol-fa (try ta, ma, ra, lo).')} title="Flatten — type b">
          ♭
        </button>
        <button disabled={off} onClick={() => alter(0)} title="Natural — type n">
          ♮
        </button>
      </div>

      <div className="pal-group">
        <button disabled={off} onClick={enterHold} title="Hold the previous note — type -">
          <span className="pal-ico">–</span>
          <span className="pal-cap">hold</span>
        </button>
        <button disabled={off} onClick={() => clearSlots()} title="Rest — Delete / Backspace">
          <span className="pal-ico pal-rest" />
          <span className="pal-cap">rest</span>
        </button>
      </div>

      <div className="pal-group pal-split" data-tour="pal-rhythm" title="Split the beat">
        <button disabled={off} data-on={beatDiv === 'whole' || undefined} onClick={() => divide('whole')} title="One note in the beat — type 1">
          <span className="pal-ico">1</span>
          <span className="pal-cap">beat</span>
        </button>
        <button disabled={off} data-on={beatDiv === 'half' || undefined} onClick={() => divide('half')} title="Two half-beats (d.r) — type 2">
          <span className="pal-ico">½</span>
          <span className="pal-cap">d.r</span>
        </button>
        <button disabled={off} data-on={beatDiv === 'third' || undefined} onClick={() => divide('third')} title="Three in a beat (triplet) — type 3">
          <span className="pal-ico">⅓</span>
          <span className="pal-cap">d.r.m</span>
        </button>
        <button disabled={off} data-on={beatDiv === 'quarter' || undefined} onClick={() => divide('quarter')} title="Four quarter-beats — type 4">
          <span className="pal-ico">¼</span>
          <span className="pal-cap">d,r.m,f</span>
        </button>
        <button disabled={off} data-on={beatDiv === 'dotted' || undefined} onClick={() => divide('dotted')} title="Dotted: ¾ + ¼ (d.,r) — type 5">
          <span className="pal-ico">¾</span>
          <span className="pal-cap">d.,r</span>
        </button>
      </div>

      <div className="pal-group" data-tour="pal-words">
        <button disabled={off} onClick={() => startLyric()} title="Edit the words — Enter, or double-click a note">
          <span className="pal-ico">Aa</span>
          <span className="pal-cap">words</span>
        </button>
      </div>

      <div className="pal-status" aria-live="polite">
        {flash ??
          (cursor
            ? `${parts[cursor.part]?.name ?? ''} · bar ${cursor.bar + 1} · beat ${cursor.beat + 1}${count > 1 ? ` · ${count} selected` : ''}`
            : 'Click any beat to start writing')}
      </div>
    </div>
  );
}
