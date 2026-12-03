import { useCallback, useEffect, useLayoutEffect, useState } from 'react';
import { motion } from 'motion/react';
import { useSel } from '../state/selection';
import { useStore } from '../state/store';
import { Close } from './icons';

export interface TourStep {
  id: string;
  chapter: string;
  selector: string;
  title: string;
  body: string;
  tip?: string;
  /** Ensure the right pane/panel is open so this step's target is visible. */
  ensure?: 'solfa' | 'staff' | 'insights';
  /** Show an optional 1-click "Insert test notes" helper on blank scores. */
  tryPhrase?: boolean;
}

const STEPS: TourStep[] = [
  // Chapter 1: Top bar
  {
    id: 'home',
    chapter: 'Top Bar',
    selector: '[data-tour="brand-home"]',
    title: 'Cantor Home',
    body: 'Click the Cantor mark anytime to return to the start screen, spin up a fresh score with different voices, or open another file. Your current draft stays autosaved locally.',
  },
  {
    id: 'file',
    chapter: 'Top Bar',
    selector: '[data-tour="menu-file"]',
    title: 'File Menu & Voice Parts',
    body: 'Start a new blank score, open .cantor or plain sol-fa text files, save a compact binary .cantor project (Ctrl+S), open the bulk text editor, or add new vocal parts (Soprano, Alto, Tenor, Bass, Baritone, Mezzo, Solo).',
  },
  {
    id: 'export',
    chapter: 'Top Bar',
    selector: '[data-tour="menu-export"]',
    title: 'Export Menu',
    body: 'Open the customizable PDF / Print studio (Sol-fa, Staff, or Both), or export your score directly to MusicXML (MuseScore, Sibelius, Finale), MIDI audio, ABC notation, or plain sol-fa text.',
  },
  {
    id: 'undo-redo',
    chapter: 'Top Bar',
    selector: '[data-tour="undo-redo"]',
    title: 'Undo & Redo',
    body: 'Step backward (Ctrl+Z) or forward (Ctrl+Shift+Z) through up to 200 edits. Try ideas freely without worrying about losing earlier work.',
  },
  {
    id: 'meta',
    chapter: 'Top Bar',
    selector: '[data-tour="score-meta"]',
    title: 'Key (Doh), Time & Bars / Line',
    body: 'Choose which pitch “doh” sits on — every note, staff key signature, and playback pitch transposes live. Set time signature (2/4–12/8) and how many bars appear per system.',
  },
  {
    id: 'views',
    chapter: 'Top Bar',
    selector: '[data-tour="view-controls"]',
    title: 'View Mode & Staff Style',
    body: 'Switch between Sol-fa, Both (split view), and Staff notation. When Staff is visible, toggle Open (one staff per part) or Closed (hymn-style SA on treble, TB on bass).',
  },
  {
    id: 'chords',
    chapter: 'Top Bar',
    selector: '[data-tour="chords-select"]',
    title: 'Live Chord Analysis',
    body: 'Automatically detects the harmony sounding under every beat. Display chord symbols (C G7), Roman numerals (I V7), or turn Off. Click any chord in the sheet to hear it.',
  },
  // Chapter 2: Writing Sol-fa
  {
    id: 'header',
    chapter: 'Editor',
    selector: '[data-tour="sheet-head"]',
    title: 'Piece Title & Composer',
    body: 'Click directly to rename your piece and add the composer. Both flow automatically into your exported PDF header and suggested filename (<Title> - <Composer>).',
    ensure: 'solfa',
  },
  {
    id: 'palette',
    chapter: 'Editor',
    selector: '[data-tour="palette"]',
    title: 'Note Entry Palette',
    body: 'Click any beat, then tap buttons (or type on your keyboard): d r m f s l t notes, d′/d‚ octaves, ♯/♭/♮ chromatics (fe, ta…), – hold, rest/clear, 1–5 beat splits (½, triplet ⅓, ¼, dotted ¾), and Aa for lyrics.',
    ensure: 'solfa',
  },
  {
    id: 'bar-head',
    chapter: 'Editor',
    selector: '[data-tour="bar-head"]',
    title: 'Bar Number, Markings & Bar Tools',
    body: 'Click a bar number to start playback from that measure. Click “+ marking” to label sections (Verse 1, Refrain, ②). Use + and × to insert or delete bars.',
    ensure: 'solfa',
  },
  {
    id: 'part-label',
    chapter: 'Editor',
    selector: '[data-tour="part-label"]',
    title: 'Part Settings (S, A, T, B…)',
    body: 'Click any part letter on the left to rename it, change its clef, adjust octave shift (Tenor & Bass sound an octave lower by default), edit comfortable vocal range, swap playback instrument, reorder, or remove the part.',
    ensure: 'solfa',
  },
  {
    id: 'grid',
    chapter: 'Editor',
    selector: '[data-tour="solfa-system"]',
    title: 'Interactive Sol-fa Grid',
    body: 'Click any beat cell and type d–t (or tap the palette above) — the cursor advances automatically. Double-click any note (or press Enter) to type lyrics: Space jumps to the next note and “-” hyphenates syllables.',
    tip: 'Click any beat in Bar 1 right now to try writing, or use the quick button below to test a 4-note phrase.',
    ensure: 'solfa',
    tryPhrase: true,
  },
  {
    id: 'add-bars',
    chapter: 'Editor',
    selector: '[data-tour="add-bars"]',
    title: 'Add More Bars',
    body: 'Click “Add bars” at the foot of your sheet whenever your piece needs another system of measures.',
    ensure: 'solfa',
  },
  // Chapter 3: Staff & Check
  {
    id: 'staff',
    chapter: 'Staff & Check',
    selector: '[data-tour="staff-pane"]',
    title: 'Live Staff Notation',
    body: 'Your sol-fa engraves to standard staff notation in real time with proper key signatures, ties across barlines, triplets, and aligned lyrics. Click any staff note to select and audition it.',
    ensure: 'staff',
  },
  {
    id: 'insights',
    chapter: 'Staff & Check',
    selector: '[data-tour="insights-panel"]',
    title: 'Check & Sol-fa Guide Panel',
    body: 'The Check tab flags rhythm issues, out-of-range notes, voice crossing, and parallel 5ths/8ves — click any item to jump straight there and hear the chord. Switch to Sol-fa guide for a full quick-reference.',
    ensure: 'insights',
  },
  // Chapter 4: Transport & Mixer
  {
    id: 'play',
    chapter: 'Mixer',
    selector: '[data-tour="transport-play"]',
    title: 'Play, Stop & Position',
    body: 'Press Space or tap Play to hear your choir sing (sampled voices with offline synth fallback). Stop resets to your cursor bar, and the counter tracks live bar:beat progress.',
  },
  {
    id: 'transport-opts',
    chapter: 'Mixer',
    selector: '[data-tour="transport-opts"]',
    title: 'Loop, Metronome, Count-in & Tempo',
    body: 'Loop the active line (with custom from/to bars), toggle the metronome click, add a 1-bar count-in (1·2·3·4), toggle hear-notes-as-you-type (Ear), and drag the tempo slider (30–200 BPM).',
  },
  {
    id: 'mixer',
    chapter: 'Mixer',
    selector: '[data-tour="transport-mixer"]',
    title: 'Per-Part Choir Mixer',
    body: 'Balance each voice independently with its slider, or tap M (Mute) and S (Solo) so singers can rehearse their own part alone.',
  },
  // Chapter 5: Quick Tools & Export
  {
    id: 'quick-actions',
    chapter: 'Export',
    selector: '[data-tour="quick-actions"]',
    title: 'PDF Studio, Bulk Text, Check & Tour',
    body: 'One-click shortcuts on the right: Printer (Ctrl+P) opens the compact 1-page PDF customizer with live preview; </> edits the whole score as plain text; Spark toggles Check & Guide; ? replays this walkthrough anytime.',
    tip: 'You’re all set — click Finish to start composing your own piece.',
  },
];

const CHAPTERS = Array.from(new Set(STEPS.map((s) => s.chapter)));

interface RectBox {
  top: number;
  left: number;
  width: number;
  height: number;
}

export function Walkthrough({ onClose }: { onClose: () => void }) {
  const [index, setIndex] = useState(0);
  const [rect, setRect] = useState<RectBox | null>(null);
  const [tested, setTested] = useState(false);

  const step = STEPS[index];
  const isFirst = index === 0;
  const isLast = index === STEPS.length - 1;

  // Ensure the target view / panel is open for steps that inspect Staff, Sol-fa, or Insights.
  useEffect(() => {
    const st = useStore.getState();
    const isPhone = window.matchMedia('(max-width: 720px)').matches;
    if (step.ensure === 'solfa') {
      if (st.prefs.view === 'staff') st.setPrefs({ view: isPhone ? 'solfa' : 'split' });
      if (isPhone && st.prefs.insights) st.setPrefs({ insights: false });
    } else if (step.ensure === 'staff') {
      if (st.prefs.view === 'solfa') st.setPrefs({ view: isPhone ? 'staff' : 'split' });
      if (isPhone && st.prefs.insights) st.setPrefs({ insights: false });
    } else if (step.ensure === 'insights') {
      if (!st.prefs.insights) st.setPrefs({ insights: true });
    }
  }, [step]);

  const measure = useCallback(() => {
    const el = document.querySelector<HTMLElement>(step.selector);
    if (!el) {
      setRect(null);
      return;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setRect(null);
      return;
    }
    const pad = 6;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.max(4, r.left - pad);
    const top = Math.max(4, r.top - pad);
    const right = Math.min(vw - 4, r.right + pad);
    const bottom = Math.min(vh - 4, r.bottom + pad);
    setRect({
      top,
      left,
      width: Math.max(24, right - left),
      height: Math.max(24, bottom - top),
    });
  }, [step.selector]);

  useLayoutEffect(() => {
    const el = document.querySelector<HTMLElement>(step.selector);
    el?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
    // Measure immediately and again after layout/scroll settles.
    const t1 = window.setTimeout(measure, 40);
    const t2 = window.setTimeout(measure, 240);
    window.addEventListener('resize', measure);
    window.addEventListener('scroll', measure, true);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      window.removeEventListener('resize', measure);
      window.removeEventListener('scroll', measure, true);
    };
  }, [measure, step.selector, index]);

  // Keyboard navigation while tour is open (skip when user is typing in an input).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest('input, textarea, select')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' && !isLast) {
        e.preventDefault();
        setIndex((i) => Math.min(STEPS.length - 1, i + 1));
      } else if (e.key === 'ArrowLeft' && !isFirst) {
        e.preventDefault();
        setIndex((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isFirst, isLast, onClose]);

  const insertSamplePhrase = () => {
    const st = useStore.getState();
    st.setBar(0, 0, "d :m :s :d'");
    st.setLyric(0, 0, 'Sing to the Lord');
    useSel.getState().select({ part: 0, bar: 0, beat: 0, idx: 0 });
    setTested(true);
  };

  // Compute smart callout card position clamped inside viewport.
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  const isNarrow = vw < 680;
  const cardW = isNarrow ? vw - 24 : 368;
  const estCardH = step.tryPhrase ? 380 : step.tip ? 310 : 255;

  let cardStyle: React.CSSProperties;
  if (isNarrow || !rect) {
    // On phones or fallback, anchor away from the highlighted control (top vs bottom).
    const anchorTop = rect && rect.top > vh * 0.48;
    cardStyle = {
      left: 12,
      width: cardW,
      ...(anchorTop ? { top: 12 } : { bottom: 14 }),
    };
  } else {
    const spaceBelow = vh - (rect.top + rect.height);
    const spaceAbove = rect.top;
    const spaceLeft = rect.left;
    const spaceRight = vw - (rect.left + rect.width);

    let top = rect.top + rect.height + 14;
    let left = Math.min(Math.max(14, rect.left), vw - cardW - 14);

    if (spaceBelow >= estCardH + 14) {
      top = rect.top + rect.height + 14;
    } else if (spaceAbove >= estCardH + 14) {
      top = Math.max(14, rect.top - estCardH - 14);
    } else if (spaceRight >= cardW + 24) {
      left = rect.left + rect.width + 14;
      top = Math.min(Math.max(14, rect.top), vh - estCardH - 14);
    } else if (spaceLeft >= cardW + 24) {
      left = rect.left - cardW - 14;
      top = Math.min(Math.max(14, rect.top), vh - estCardH - 14);
    } else {
      top = Math.min(Math.max(14, vh - estCardH - 18), vh - 200);
    }
    cardStyle = { top, left, width: cardW };
  }

  return (
    <div className="tour-layer" role="dialog" aria-modal="false" aria-label={`Walkthrough: ${step.title}`}>
      {rect ? (
        <motion.div
          className="tour-spot"
          initial={false}
          animate={{
            top: rect.top,
            left: rect.left,
            width: rect.width,
            height: rect.height,
          }}
          transition={{ duration: 0.24, ease: [0.2, 0.8, 0.2, 1] }}
        />
      ) : (
        <div className="tour-dim" />
      )}

      <motion.div
        key={step.id}
        className="tour-card"
        style={cardStyle}
        initial={{ opacity: 0, y: 8, scale: 0.98 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
      >
        <div className="tour-chapters" role="tablist" aria-label="Walkthrough chapters">
          {CHAPTERS.map((ch) => {
            const firstIdx = STEPS.findIndex((s) => s.chapter === ch);
            const active = step.chapter === ch;
            return (
              <button
                key={ch}
                type="button"
                role="tab"
                aria-selected={active}
                className="tour-ch"
                onClick={() => setIndex(firstIdx)}
              >
                {ch}
              </button>
            );
          })}
          <button
            type="button"
            className="icon-btn tour-close"
            onClick={onClose}
            aria-label="Close walkthrough"
            title="Exit tour (Esc)"
          >
            <Close width={15} height={15} />
          </button>
        </div>

        <div className="tour-meta">
          <span>
            Step {index + 1} of {STEPS.length}
          </span>
          <div className="tour-bar">
            <div className="tour-bar-fill" style={{ width: `${((index + 1) / STEPS.length) * 100}%` }} />
          </div>
        </div>

        <h3 className="tour-title">{step.title}</h3>
        <p className="tour-body">{step.body}</p>
        {step.tip && <p className="tour-tip">{step.tip}</p>}

        {step.tryPhrase && (
          <button
            type="button"
            className="tour-try"
            onClick={insertSamplePhrase}
            disabled={tested}
          >
            {tested
              ? 'Inserted “d :m :s :d′” in Bar 1 (Ctrl+Z to clear)'
              : 'Insert 4-note test phrase in Bar 1'}
          </button>
        )}

        <div className="tour-actions">
          <button type="button" className="tour-skip" onClick={onClose}>
            Skip tour
          </button>
          <div className="tour-nav">
            <button
              type="button"
              className="ghost-btn tour-btn"
              disabled={isFirst}
              onClick={() => setIndex((i) => Math.max(0, i - 1))}
            >
              Back
            </button>
            {isLast ? (
              <button type="button" className="primary-btn tour-btn" onClick={onClose}>
                Finish
              </button>
            ) : (
              <button
                type="button"
                className="primary-btn tour-btn"
                onClick={() => setIndex((i) => Math.min(STEPS.length - 1, i + 1))}
              >
                Next
              </button>
            )}
          </div>
        </div>
      </motion.div>
    </div>
  );
}
