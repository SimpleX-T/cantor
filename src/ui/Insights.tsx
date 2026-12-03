import { useState } from 'react';
import type { Diagnostic } from '../core/types';
import { TICKS_PER_BEAT } from '../core/types';
import { useStore } from '../state/store';
import { Close } from './icons';
import { hearChordAt } from './playback';
import { revealSlot } from './editor/commands';
import { partColor } from './theme';

const LABEL: Record<string, string> = {
  syntax: 'Notation',
  subdivision: 'Rhythm',
  'beat-count': 'Beats',
  'lyrics-overflow': 'Lyrics',
  range: 'Range',
  crossing: 'Crossing',
  spacing: 'Spacing',
  'parallel-fifths': 'Parallel 5ths',
  'parallel-octaves': 'Parallel 8ves',
};

function jump(d: Diagnostic) {
  if (d.bar === undefined) return;
  const st = useStore.getState();
  st.setCursorBar(d.bar);
  revealSlot(d.partIndex ?? 0, d.bar, d.tick ?? 0);
  if (d.code.startsWith('parallel') || d.code === 'crossing') {
    hearChordAt(d.bar * st.built.barTicks + (d.tick ?? 0));
  }
}

const CHEATS: [string, string][] = [
  ['d r m f s l t', 'doh ray me fah soh lah te'],
  ["d'  d,", 'octave above / below'],
  ['d :r :m :f', 'one note per beat'],
  ['d :- :- :-', '“-” holds the note'],
  ['d.r', 'two half-beats'],
  ['d.r.m', 'three in a beat (triplet)'],
  ['d,r.m,f', 'four quarter-beats'],
  ['d.,r', 'dotted: ¾ + ¼'],
  ['(blank)', 'rest'],
  ['fe se de re le', 'sharpened ↑'],
  ['ta ma ra lo', 'flattened ↓'],
  ['double-click a note', 'type its word; Space jumps to the next note, “-” joins syllables'],
];

export function Insights() {
  const built = useStore((s) => s.built);
  const analysis = useStore((s) => s.analysis);
  const parts = useStore((s) => s.score.parts);
  const setPrefs = useStore((s) => s.setPrefs);
  const [tab, setTab] = useState<'issues' | 'guide'>('issues');

  const all = [...built.diagnostics, ...analysis.issues].sort(
    (a, b) => (a.bar ?? 0) - (b.bar ?? 0) || (a.tick ?? 0) - (b.tick ?? 0),
  );
  const errors = all.filter((d) => d.severity === 'error').length;
  const warnings = all.filter((d) => d.severity === 'warning').length;

  return (
    <aside className="insights" data-tour="insights-panel" aria-label="Insights">
      <div className="ins-head">
        <div className="tabs" role="tablist">
          <button role="tab" aria-selected={tab === 'issues'} onClick={() => setTab('issues')}>
            Check
            {errors + warnings > 0 && <span className="count" data-err={errors > 0 || undefined}>{errors + warnings}</span>}
          </button>
          <button role="tab" aria-selected={tab === 'guide'} onClick={() => setTab('guide')}>
            Sol-fa guide
          </button>
        </div>
        <button className="icon-btn" onClick={() => setPrefs({ insights: false })} aria-label="Close panel">
          <Close width={16} height={16} />
        </button>
      </div>

      {tab === 'issues' && (
        <div className="ins-body">
          {all.length === 0 ? (
            <div className="empty">
              <div className="empty-mark">✓</div>
              <p>No notation errors and no voice-leading flags.</p>
            </div>
          ) : (
            <ul className="issues">
              {all.map((d, i) => (
                <li key={i}>
                  <button className="issue" data-sev={d.severity} onClick={() => jump(d)}>
                    <span className="issue-where" style={{ '--part': partColor(d.partIndex ?? 0) } as React.CSSProperties}>
                      <b>{d.bar !== undefined ? d.bar + 1 : '–'}</b>
                      {d.tick !== undefined && d.tick > 0 && <i>.{Math.floor(d.tick / TICKS_PER_BEAT) + 1}</i>}
                      {d.partIndex !== undefined && <em>{parts[d.partIndex]?.short}</em>}
                    </span>
                    <span className="issue-text">
                      <span className="issue-kind">{LABEL[d.code] ?? d.code}</span>
                      {d.message}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p className="ins-foot">Voice-leading flags are suggestions, not rules. Click one to jump there and hear the chord.</p>
        </div>
      )}

      {tab === 'guide' && (
        <div className="ins-body">
          <dl className="cheats">
            {CHEATS.map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <p className="ins-foot">
            Click a beat and type: <code>d r m f s l t</code> write notes and move on, <code>'</code> and <code>,</code> change octave, <code>-</code> holds,
            <code>⌫</code> rests, <code>1</code>–<code>5</code> split the beat, <code>Enter</code> edits the words. Every key also has a button in the palette.
            Tenor and bass sound an octave below what’s written by default; change that per part by clicking its letter.
          </p>
        </div>
      )}
    </aside>
  );
}
