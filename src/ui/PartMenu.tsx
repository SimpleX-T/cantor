import { useEffect, useRef } from 'react';
import { INSTRUMENTS } from '../core/instruments';
import { midiName } from '../core/pitch';
import type { Clef } from '../core/types';
import { useStore } from '../state/store';
import { partColor } from './theme';

const SHIFT_LABEL: Record<number, string> = {
  [-2]: 'Two octaves lower',
  [-1]: 'Octave lower (tenor/bass style)',
  0: 'As written',
  1: 'Octave higher',
};

export function PartMenu({ part, anchor, onClose }: { part: number; anchor: DOMRect; onClose: () => void }) {
  const p = useStore((s) => s.score.parts[part]);
  const count = useStore((s) => s.score.parts.length);
  const { setPart, removePart, movePart } = useStore.getState();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const down = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    setTimeout(() => window.addEventListener('mousedown', down));
    window.addEventListener('keydown', key);
    ref.current?.querySelector<HTMLInputElement>('input')?.focus();
    return () => {
      window.removeEventListener('mousedown', down);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);

  if (!p) return null;
  const top = Math.min(anchor.bottom + 8, window.innerHeight - 420);
  const left = Math.min(anchor.left, window.innerWidth - 316);

  return (
    <div className="popover part-menu" ref={ref} style={{ top, left, '--part': partColor(part) } as React.CSSProperties} role="dialog" aria-label={`${p.name} settings`}>
      <div className="pm-head">
        <span className="pm-chip">{p.short}</span>
        <input value={p.name} onChange={(e) => setPart(part, { name: e.target.value })} aria-label="Part name" />
      </div>
      <label className="pm-row">
        <span>Label</span>
        <input value={p.short} maxLength={4} onChange={(e) => setPart(part, { short: e.target.value || '?' })} />
      </label>
      <label className="pm-row">
        <span>Sounds</span>
        <select value={p.octaveShift} onChange={(e) => setPart(part, { octaveShift: Number(e.target.value) })}>
          {[-2, -1, 0, 1].map((v) => (
            <option key={v} value={v}>
              {SHIFT_LABEL[v]}
            </option>
          ))}
        </select>
      </label>
      <label className="pm-row">
        <span>Clef</span>
        <select value={p.clef} onChange={(e) => setPart(part, { clef: e.target.value as Clef })}>
          <option value="treble">Treble</option>
          <option value="treble-8">Tenor (treble 8vb)</option>
          <option value="bass">Bass</option>
        </select>
      </label>
      <label className="pm-row">
        <span>Voice</span>
        <select value={p.instrument} onChange={(e) => setPart(part, { instrument: e.target.value })}>
          {INSTRUMENTS.map((i) => (
            <option key={i.id} value={i.id}>
              {i.label}
            </option>
          ))}
        </select>
      </label>
      <div className="pm-row">
        <span>Range</span>
        <div className="pm-range">
          <input type="number" value={p.range[0]} min={24} max={p.range[1]} onChange={(e) => setPart(part, { range: [Number(e.target.value), p.range[1]] })} aria-label="Lowest note (MIDI)" />
          <em>{midiName(p.range[0])}</em>
          <span>–</span>
          <input type="number" value={p.range[1]} min={p.range[0]} max={108} onChange={(e) => setPart(part, { range: [p.range[0], Number(e.target.value)] })} aria-label="Highest note (MIDI)" />
          <em>{midiName(p.range[1])}</em>
        </div>
      </div>
      <div className="pm-actions">
        <button disabled={part === 0} onClick={() => movePart(part, -1)}>Move up</button>
        <button disabled={part === count - 1} onClick={() => movePart(part, 1)}>Move down</button>
        <button
          className="danger"
          disabled={count <= 1}
          onClick={() => {
            if (confirm(`Remove ${p.name}? Its notes and lyrics will be deleted (undo brings them back).`)) {
              removePart(part);
              onClose();
            }
          }}
        >
          Remove
        </button>
      </div>
    </div>
  );
}
