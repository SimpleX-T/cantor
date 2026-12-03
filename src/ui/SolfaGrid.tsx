import { useEffect, useRef, useState } from 'react';
import { usePlayer } from '../audio/engine';
import { keyInfo } from '../core/pitch';
import { useSel } from '../state/selection';
import { useStore } from '../state/store';
import { BarCell } from './editor/BarCell';
import {
  alter,
  clearSlots,
  divide,
  enterHold,
  enterNote,
  move,
  movePart,
  nextBar,
  octave,
  startLyric,
} from './editor/commands';
import { Palette } from './editor/Palette';
import { Close, Play, Plus } from './icons';
import { PartMenu } from './PartMenu';
import { partColor } from './theme';

const NOTE_KEYS = 'drmfslt';
const DIV_KEYS = { '1': 'whole', '2': 'half', '3': 'third', '4': 'quarter', '5': 'dotted' } as const;

/** Keyboard: type notes like Domisol — letters write, the cursor moves on. */
function useEditorKeys() {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select, [contenteditable], dialog')) return;
      if (e.ctrlKey || e.metaKey) return;
      const { cursor } = useSel.getState();
      if (!cursor) return;
      const k = e.key;
      let handled = true;
      if (k.length === 1 && NOTE_KEYS.includes(k.toLowerCase()) && !e.altKey) enterNote(NOTE_KEYS.indexOf(k.toLowerCase()));
      else if (k === '-' || k === '_') enterHold();
      else if (k === 'Backspace') clearSlots(true);
      else if (k === 'Delete') clearSlots();
      else if (k === "'" || k === '+' || (e.altKey && k === 'ArrowUp')) octave(1);
      else if (k === ',' || (e.altKey && k === 'ArrowDown')) octave(-1);
      else if (k === '#') alter(1);
      else if (k === 'b') alter(-1);
      else if (k === 'n') alter(0);
      else if (k in DIV_KEYS) divide(DIV_KEYS[k as keyof typeof DIV_KEYS]);
      else if (k === 'ArrowRight') move(1, e.shiftKey);
      else if (k === 'ArrowLeft') move(-1, e.shiftKey);
      else if (k === 'ArrowDown') movePart(1);
      else if (k === 'ArrowUp') movePart(-1);
      else if (k === 'Tab') nextBar(e.shiftKey ? -1 : 1);
      else if (k === 'Enter') startLyric();
      else if (k === 'Escape') useSel.getState().clear();
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}

function SystemPlayhead({ first, count, barTicks }: { first: number; count: number; barTicks: number }) {
  const pos = usePlayer((s) => {
    if (!s.playing || s.tick < 0) return null;
    const rel = s.tick / barTicks - first;
    return rel >= 0 && rel < count ? Math.round(rel * 400) / 400 : null;
  });
  if (pos === null) return null;
  return <div className="sys-playhead" style={{ '--ph': pos / count } as React.CSSProperties} />;
}

export function SolfaGrid() {
  const score = useStore((s) => s.score);
  const built = useStore((s) => s.built);
  const analysis = useStore((s) => s.analysis);
  const prefs = useStore((s) => s.prefs);
  const cursorBar = useStore((s) => s.cursorBar);
  const loop = useStore((s) => s.loop);
  const { setAnnotation, setMeta, addBars, insertBar, deleteBar, setCursorBar } = useStore.getState();
  const [menuFor, setMenuFor] = useState<{ part: number; anchor: DOMRect } | null>(null);
  const [copiedSlug, setCopiedSlug] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const bpl = prefs.barsPerLine;

  useEditorKeys();

  // Playback starts from wherever the cursor is.
  useEffect(
    () =>
      useSel.subscribe((s, prev) => {
        if (s.cursor && s.cursor.bar !== prev.cursor?.bar) useStore.getState().setCursorBar(s.cursor.bar);
      }),
    [],
  );

  // Clicking empty space deselects.
  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('.bar, .palette, .transport, .popover, .menu-list, .insights, .dialog')) return;
      useSel.getState().clear();
    };
    window.addEventListener('pointerdown', down);
    return () => window.removeEventListener('pointerdown', down);
  }, []);

  // Follow the playhead: keep the sounding line in view.
  useEffect(() => {
    let lastSystem = -1;
    return usePlayer.subscribe((s) => {
      if (!s.playing || s.tick < 0) return;
      const { built: b, prefs: p } = useStore.getState();
      const system = Math.floor(Math.floor(s.tick / b.barTicks) / p.barsPerLine) * p.barsPerLine;
      if (system === lastSystem) return;
      lastSystem = system;
      const el = root.current?.querySelector<HTMLElement>(`.system[data-first="${system}"]`);
      const pane = root.current?.closest<HTMLElement>('.pane-scroll');
      if (!el || !pane) return;
      const r = el.getBoundingClientRect();
      const pr = pane.getBoundingClientRect();
      if (r.top < pr.top + 60 || r.bottom > pr.bottom - 110) {
        pane.scrollBy({ top: r.top - pr.top - 70, behavior: 'smooth' });
      }
    });
  }, []);

  const systems: number[] = [];
  for (let b = 0; b < built.barCount; b += bpl) systems.push(b);

  const playFrom = (bar: number) => {
    setCursorBar(bar);
    window.dispatchEvent(new CustomEvent('cantor:play-from', { detail: bar }));
  };

  const k = keyInfo(score.key);
  const chordsByBar = new Map<number, typeof analysis.chords>();
  for (const c of analysis.chords) {
    const list = chordsByBar.get(c.bar) ?? [];
    list.push(c);
    chordsByBar.set(c.bar, list);
  }
  const barError = (pi: number, bar: number) => built.parsed[pi]?.[bar]?.errors[0]?.message;

  return (
    <>
      <Palette />
      <div className="sheet" ref={root} tabIndex={0} aria-label="Sol-fa score. Click a beat, then type d r m f s l t.">
        <header className="sheet-head" data-tour="sheet-head">
          <input className="sheet-title" value={score.title} onChange={(e) => setMeta({ title: e.target.value })} aria-label="Title" placeholder="Untitled" />
          <div className="sheet-meta">
            <span>
              Doh is <b>{k.label}</b>
            </span>
            <span className="dot" />
            <span>
              {score.beatsPerBar}/{score.beatUnit}
            </span>
            <span className="dot" />
            <span>♩ = {score.tempo}</span>
            <input className="sheet-composer" value={score.composer} onChange={(e) => setMeta({ composer: e.target.value })} placeholder="Composer" aria-label="Composer" />
            <button
              type="button"
              className="sheet-slug"
              title={`Composition ID: ${score.id} — click to copy slug`}
              onClick={() => {
                navigator.clipboard?.writeText(score.slug).catch(() => {});
                setCopiedSlug(true);
                setTimeout(() => setCopiedSlug(false), 1600);
              }}
            >
              {copiedSlug ? 'copied slug' : `#${score.slug}`}
            </button>
          </div>
        </header>

        {systems.map((first) => {
          const count = Math.min(bpl, built.barCount - first);
          const bars = Array.from({ length: count }, (_, i) => first + i);
          return (
            <section className="system" key={first} data-first={first} data-tour={first === 0 ? 'solfa-system' : undefined} style={{ '--cols': bpl } as React.CSSProperties}>
              <div className="sys-row sys-bars">
                <div className="label-col" />
                {bars.map((bar) => (
                  <div className="bar-head" key={bar} data-tour={bar === 0 ? 'bar-head' : undefined} data-cursor={bar === cursorBar || undefined} data-loop={loop && bar >= loop.from && bar < loop.to ? true : undefined}>
                    <button className="bar-num" onClick={() => playFrom(bar)} title={`Play from bar ${bar + 1}`}>
                      <span>{bar + 1}</span>
                      <Play width={11} height={11} />
                    </button>
                    <input className="bar-ann" value={score.annotations[bar] ?? ''} onChange={(e) => setAnnotation(bar, e.target.value)} placeholder="+ marking" aria-label={`Marking above bar ${bar + 1}`} />
                    <div className="bar-tools">
                      <button onClick={() => insertBar(bar)} title="Insert a bar before" aria-label={`Insert a bar before bar ${bar + 1}`}>
                        <Plus width={12} height={12} />
                      </button>
                      <button onClick={() => deleteBar(bar)} title="Delete bar" aria-label={`Delete bar ${bar + 1}`}>
                        <Close width={12} height={12} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="sys-body">
                {score.parts.map((p, pi) => (
                  <div className="sys-row" key={p.id}>
                    <button
                      className="label-col part-label"
                      data-tour={first === 0 && pi === 0 ? 'part-label' : undefined}
                      style={{ '--part': partColor(pi) } as React.CSSProperties}
                      onClick={(e) => setMenuFor({ part: pi, anchor: e.currentTarget.getBoundingClientRect() })}
                      title={`${p.name} — settings`}
                    >
                      {p.short}
                    </button>
                    {bars.map((bar) => (
                      <BarCell
                        key={bar}
                        part={pi}
                        bar={bar}
                        text={p.bars[bar] ?? ''}
                        lyrics={p.lyrics[bar] ?? ''}
                        beatsPerBar={score.beatsPerBar}
                        barTicks={built.barTicks}
                        error={barError(pi, bar)}
                      />
                    ))}
                  </div>
                ))}
                <SystemPlayhead first={first} count={bpl} barTicks={built.barTicks} />
              </div>

              {prefs.showChords !== 'off' && (
                <div className="sys-row sys-chords">
                  <div className="label-col chord-label">{prefs.showChords === 'roman' ? 'fn' : 'ch'}</div>
                  {bars.map((bar) => (
                    <div className="chord-cell" key={bar}>
                      {(chordsByBar.get(bar) ?? []).map((c, ci, list) => (
                        <button
                          key={c.tick}
                          className="chord"
                          style={{
                            left: `${(c.offset / built.barTicks) * 100}%`,
                            maxWidth: `${(((list[ci + 1]?.offset ?? built.barTicks) - c.offset) / built.barTicks) * 100}%`,
                          }}
                          title={`${c.symbol} · ${c.roman} — click to hear`}
                          onClick={() => window.dispatchEvent(new CustomEvent('cantor:chord', { detail: c.tick }))}
                        >
                          {prefs.showChords === 'roman' ? c.roman : c.symbol}
                        </button>
                      ))}
                    </div>
                  ))}
                </div>
              )}
            </section>
          );
        })}

        <div className="sheet-foot" data-tour="add-bars">
          <button className="ghost-btn" onClick={() => addBars(bpl)}>
            <Plus width={14} height={14} /> Add {bpl} bars
          </button>
          <span className="hint">
            Type <kbd>d</kbd>…<kbd>t</kbd> · <kbd>'</kbd>/<kbd>,</kbd> octave · <kbd>-</kbd> hold · <kbd>⌫</kbd> rest · <kbd>1</kbd>–<kbd>5</kbd> split ·{' '}
            <kbd>Enter</kbd> words · <kbd>Shift</kbd>+click to select many
          </span>
        </div>

        {menuFor && <PartMenu part={menuFor.part} anchor={menuFor.anchor} onClose={() => setMenuFor(null)} />}
      </div>
    </>
  );
}
