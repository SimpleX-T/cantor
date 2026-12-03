import { memo, useEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { engine, usePlayer } from '../../audio/engine';
import { barToModel, lyricTokens, onsetIndex, refAt } from '../../core/edit';
import type { BarModel } from '../../core/edit';
import { solfaToMidi } from '../../core/pitch';
import type { SolfaNote } from '../../core/types';
import { slotKey, useSel } from '../../state/selection';
import type { SlotRef } from '../../state/selection';
import { useStore } from '../../state/store';
import { partColor } from '../theme';
import { commitSyllable, neighbourNote, rangeTo, startLyric, syllableOf } from './commands';

function NoteGlyph({ note }: { note: SolfaNote }) {
  return (
    <span className="ng">
      {note.syllable}
      {note.octave > 0 && <sup>{'′'.repeat(note.octave)}</sup>}
      {note.octave < 0 && <sub>{'‚'.repeat(-note.octave)}</sub>}
    </span>
  );
}

function Syllable({ text }: { text: string | undefined }) {
  if (!text || text === '*') return null;
  if (text === '_') return <span className="ext" aria-label="held syllable" />;
  if (text.endsWith('-')) {
    return (
      <>
        {text.slice(0, -1)}
        <span className="hyph">-</span>
      </>
    );
  }
  return <>{text}</>;
}

/** Inline syllable editor: Space/Tab moves to the next note, "-" hyphenates. */
function LyricInput({ at }: { at: SlotRef }) {
  const [value, setValue] = useState(() => {
    const s = syllableOf(at);
    return s === '*' ? '' : s;
  });
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);

  const finish = (text: string, then: 'next' | 'prev' | 'stay' | 'cancel') => {
    if (done.current) return;
    done.current = true;
    if (then !== 'cancel') commitSyllable(at, text);
    const sel = useSel.getState();
    if (then === 'next' || then === 'prev') {
      const n = neighbourNote(at, then === 'next' ? 1 : -1);
      if (n) return startLyric(n);
    }
    sel.editLyric(null);
    document.querySelector<HTMLElement>('.sheet')?.focus({ preventScroll: true });
  };

  return (
    <input
      ref={ref}
      className="syl-input"
      value={value}
      size={Math.max(2, value.length + 1)}
      spellCheck={false}
      aria-label="Syllable"
      onChange={(e) => setValue(e.target.value.replace(/\s/g, ''))}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === ' ' || (e.key === 'Tab' && !e.shiftKey)) {
          e.preventDefault();
          finish(value, 'next');
        } else if (e.key === 'Tab' && e.shiftKey) {
          e.preventDefault();
          finish(value, 'prev');
        } else if (e.key === '-' && value && !value.endsWith('-')) {
          e.preventDefault();
          finish(`${value}-`, 'next');
        } else if (e.key === 'Enter') {
          e.preventDefault();
          finish(value, 'stay');
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(value, 'cancel');
        }
      }}
      onBlur={() => finish(value, 'stay')}
    />
  );
}

interface Props {
  part: number;
  bar: number;
  text: string;
  lyrics: string;
  beatsPerBar: number;
  barTicks: number;
  error?: string;
}

export const BarCell = memo(function BarCell({ part, bar, text, lyrics, beatsPerBar, barTicks, error }: Props) {
  const model: BarModel = useMemo(() => barToModel(text, beatsPerBar), [text, beatsPerBar]);
  const syllables = useMemo(() => lyricTokens(lyrics), [lyrics]);

  // Subscribe only to this bar's slice of selection / playhead.
  const prefix = `${part}:${bar}:`;
  const selKeys = useSel((s) => s.selected.filter((r) => r.part === part && r.bar === bar).map(slotKey).join('|'));
  const cursorKey = useSel((s) => (s.cursor && s.cursor.part === part && s.cursor.bar === bar ? slotKey(s.cursor) : ''));
  const lyricKey = useSel((s) => (s.lyric && s.lyric.part === part && s.lyric.bar === bar ? slotKey(s.lyric) : ''));
  const nowKey = usePlayer((s) => {
    if (!s.playing) return '';
    const t = s.tick - bar * barTicks;
    if (t < 0 || t >= barTicks) return '';
    const r = refAt(model, t);
    return `${prefix}${r.beat}:${r.idx}`;
  });
  const selected = new Set(selKeys ? selKeys.split('|') : []);

  const onDown = (e: ReactPointerEvent, r: SlotRef) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const sel = useSel.getState();
    if (e.shiftKey) rangeTo(r);
    else sel.select(r, e.ctrlKey || e.metaKey ? 'toggle' : 'replace');
    document.querySelector<HTMLElement>('.sheet')?.focus({ preventScroll: true });
    const t = model[r.beat]?.[r.idx];
    const st = useStore.getState();
    if (t?.kind === 'note' && st.prefs.hearTyping && !usePlayer.getState().playing) {
      const p = st.score.parts[part];
      engine.syncParts(st.score).then(() => {
        engine.applyMix(st.score, st.mix);
        engine.audition(p.id, [solfaToMidi(t.note, st.score.key, p.octaveShift)]);
      });
    }
  };

  return (
    <div
      className="bar"
      data-at={`${part}:${bar}`}
      data-error={error ? true : undefined}
      title={error}
      style={{ '--part': partColor(part) } as React.CSSProperties}
      role="group"
      aria-label={`${useStore.getState().score.parts[part]?.name ?? ''} bar ${bar + 1}`}
    >
      {model.map((beat, b) => (
        <div className="beat" key={b}>
          {beat.map((t, i) => {
            const r: SlotRef = { part, bar, beat: b, idx: i };
            const k = slotKey(r);
            const onset = t.kind === 'note' ? onsetIndex(model, r) : -1;
            return (
              <div className="slot" key={i} style={{ flexGrow: t.dur }} data-first-in-beat={i === 0 || undefined}>
                <div
                  className={`tab tab-${t.kind}`}
                  role="button"
                  tabIndex={-1}
                  aria-pressed={selected.has(k)}
                  aria-label={t.kind === 'note' ? `${t.note.syllable}${t.note.octave > 0 ? ' high' : t.note.octave < 0 ? ' low' : ''}` : t.kind}
                  data-sel={selected.has(k) || undefined}
                  data-cursor={cursorKey === k || undefined}
                  data-now={nowKey === k || undefined}
                  onPointerDown={(e) => onDown(e, r)}
                  onDoubleClick={() => t.kind === 'note' && startLyric(r)}
                >
                  {t.kind === 'note' ? <NoteGlyph note={t.note} /> : t.kind === 'hold' ? <span className="hold-mark">–</span> : null}
                </div>
                <div
                  className="syl"
                  data-now={nowKey === k || undefined}
                  onDoubleClick={() => t.kind === 'note' && startLyric(r)}
                >
                  {lyricKey === k ? <LyricInput at={r} /> : onset >= 0 ? <Syllable text={syllables[onset]} /> : null}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
});
