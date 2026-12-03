import { useEffect, useRef, useState } from 'react';
import { makeScoreSlug } from '../core/presets';
import { fromText, toText } from '../core/text';
import { useStore } from '../state/store';
import { Close } from './icons';

/** Edit the whole score as plain text — fastest way to paste or bulk-edit parts. */
export function SourceDialog({ onClose }: { onClose: () => void }) {
  const score = useStore((s) => s.score);
  const bpl = useStore((s) => s.prefs.barsPerLine);
  const [text, setText] = useState(() => toText(score, bpl));
  const [errors, setErrors] = useState<{ line: number; message: string }[]>([]);
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    ref.current?.showModal();
  }, []);

  const apply = () => {
    const res = fromText(text);
    if (res.errors.length) return setErrors(res.errors);
    if (!res.score.parts.length) return setErrors([{ line: 0, message: 'No parts found. Lines look like “S | d :r :m :f |”.' }]);
    // Keep ids (and so mixer settings / loaded voices) for parts that still exist.
    const parts = res.score.parts.map((p) => {
      const old = score.parts.find((o) => o.short === p.short);
      return old ? { ...old, bars: p.bars, lyrics: p.lyrics } : p;
    });
    useStore.getState().setScore({
      ...res.score,
      id: score.id,
      slug: makeScoreSlug(res.score.title, score.id),
      parts,
    });
    onClose();
  };

  return (
    <dialog className="dialog" ref={ref} onClose={onClose} aria-labelledby="src-title">
      <div className="dialog-head">
        <h2 id="src-title">Score as text</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close">
          <Close />
        </button>
      </div>
      <p className="dialog-sub">
        One line per part per system: <code>S | d :r :m :f | s :- :- :- |</code>. Lyrics go on <code>S~</code>, markings on <code>@</code>. Separate systems with a blank line.
      </p>
      <textarea
        className="source"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setErrors([]);
        }}
        spellCheck={false}
        aria-label="Score source"
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') apply();
        }}
      />
      {errors.length > 0 && (
        <ul className="source-errors">
          {errors.map((e, i) => (
            <li key={i}>
              {e.line ? `Line ${e.line}: ` : ''}
              {e.message}
            </li>
          ))}
        </ul>
      )}
      <div className="dialog-actions">
        <button className="ghost-btn" onClick={onClose}>Cancel</button>
        <button className="primary-btn" onClick={apply}>
          Apply <kbd>Ctrl ↵</kbd>
        </button>
      </div>
    </dialog>
  );
}
