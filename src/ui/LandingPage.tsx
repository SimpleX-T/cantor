import { useState } from 'react';
import { motion } from 'motion/react';
import { keyInfo } from '../core/pitch';
import { ENSEMBLE_PRESETS } from '../core/presets';
import type { NewScoreOptions } from '../core/presets';
import { KEY_NAMES } from '../core/types';
import type { KeyName } from '../core/types';
import { useStore } from '../state/store';
import { openFile } from './files';
import { Close, Folder, Help, Mark } from './icons';

const TIMES: [number, 4 | 8][] = [
  [2, 4],
  [3, 4],
  [4, 4],
  [6, 8],
  [9, 8],
  [12, 8],
];

const BAR_CHOICES = [4, 8, 12, 16];

export function LandingPage({
  onStart,
  onOpenSaved,
  onOpenedFile,
  onToast,
}: {
  onStart: (opts: NewScoreOptions, withTour: boolean) => void;
  onOpenSaved: (slug: string) => void;
  onOpenedFile: () => void;
  onToast: (msg: string) => void;
}) {
  const library = useStore((s) => s.library);
  const deleteScore = useStore((s) => s.deleteScore);

  const [title, setTitle] = useState('');
  const [composer, setComposer] = useState('');
  const [ensembleId, setEnsembleId] = useState('satb');
  const [key, setKey] = useState<KeyName>('C');
  const [time, setTime] = useState('4/4');
  const [bars, setBars] = useState(8);

  const selectedEnsemble = ENSEMBLE_PRESETS.find((e) => e.id === ensembleId) ?? ENSEMBLE_PRESETS[0];

  const buildOpts = (): NewScoreOptions => {
    const [beatsPerBar, beatUnit] = time.split('/').map(Number);
    return {
      title: title.trim() || 'Untitled',
      composer: composer.trim(),
      key,
      beatsPerBar,
      beatUnit: beatUnit as 4 | 8,
      parts: selectedEnsemble.parts,
      bars,
    };
  };

  const handleOpen = async () => {
    const err = await openFile();
    if (err) onToast(err);
    else onOpenedFile();
  };

  return (
    <div className="landing">
      <div className="landing-staff-bg" aria-hidden="true">
        <span />
        <span />
        <span />
        <span />
        <span />
      </div>

      <header className="landing-nav">
        <div className="brand">
          <Mark />
          <span className="wordmark landing-wordmark">Cantor</span>
        </div>
        <div className="landing-nav-actions">
          <button className="tb-btn" onClick={handleOpen}>
            <Folder width={15} height={15} />
            <span>Open .cantor</span>
          </button>
          <button className="tb-btn" onClick={() => onStart(buildOpts(), true)}>
            <Help width={15} height={15} />
            <span>Interactive tour</span>
          </button>
        </div>
      </header>

      <main className="landing-main">
        <motion.section
          className="landing-copy"
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <div className="landing-eyebrow">Tonic sol-fa composition studio</div>
          <h1 className="landing-headline">
            Write sol-fa.
            <br />
            Hear every voice.
            <br />
            <em>Print on one page.</em>
          </h1>
          <p className="landing-sub">
            Start from a clean sheet: type <code>d r m f s l t</code> per part, audition your choir in real time, get live
            staff notation, and export compact PDFs, MIDI, MusicXML, or <code>.cantor</code> files.
          </p>

          {library.length > 0 && (
            <div className="landing-lib" aria-label="Your compositions">
              <div className="landing-lib-head">
                <span>Your compositions</span>
                <em>{library.length} saved locally</em>
              </div>
              <ul className="landing-lib-list">
                {library.map((item) => (
                  <li key={item.id} className="landing-lib-item">
                    <button
                      type="button"
                      className="landing-lib-open"
                      onClick={() => onOpenSaved(item.slug)}
                    >
                      <span className="landing-lib-top">
                        <strong>{item.title}</strong>
                        {item.composer && <i className="landing-lib-comp">{item.composer}</i>}
                      </span>
                      <span className="landing-lib-meta">
                        <code>/score/{item.slug}</code>
                        <span>
                          {keyInfo(item.key).label} · {item.beatsPerBar}/{item.beatUnit} · {item.parts.join('')}
                        </span>
                      </span>
                    </button>
                    <button
                      type="button"
                      className="icon-btn landing-lib-del"
                      title={`Delete “${item.title}”`}
                      aria-label={`Delete ${item.title}`}
                      onClick={() => {
                        if (confirm(`Delete “${item.title}” from this browser?`)) deleteScore(item.id);
                      }}
                    >
                      <Close width={14} height={14} />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="landing-pillars" aria-label="Core capabilities">
            <div className="landing-pillar">
              <strong>Live engraving</strong>
              <span>Sol-fa syncs directly to open or hymn-style staff notation.</span>
            </div>
            <div className="landing-pillar">
              <strong>Part-by-part mixer</strong>
              <span>Solo, mute, loop lines, and check voice-leading as you write.</span>
            </div>
            <div className="landing-pillar">
              <strong>Compact 1-page PDFs</strong>
              <span>Customize margins, density, parts, chords, and <code>.cantor</code> saves.</span>
            </div>
          </div>
        </motion.section>

        <motion.section
          className="landing-card"
          aria-label="Create a new score"
          initial={{ opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, delay: 0.08, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <div className="landing-card-head">
            <h2>Start from scratch</h2>
            <span>Blank score · ready in seconds</span>
          </div>

          <form
            className="landing-form"
            onSubmit={(e) => {
              e.preventDefault();
              onStart(buildOpts(), false);
            }}
          >
            <div className="landing-field-row">
              <label className="landing-field">
                <span>Piece title</span>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="Untitled"
                />
              </label>
              <label className="landing-field">
                <span>Composer</span>
                <input
                  type="text"
                  value={composer}
                  onChange={(e) => setComposer(e.target.value)}
                  placeholder="Your name (optional)"
                />
              </label>
            </div>

            <div className="landing-field">
              <span>Voices</span>
              <div className="landing-ensembles" role="radiogroup" aria-label="Voice ensemble">
                {ENSEMBLE_PRESETS.map((ens) => (
                  <button
                    type="button"
                    key={ens.id}
                    role="radio"
                    aria-checked={ensembleId === ens.id}
                    className="landing-ens-btn"
                    onClick={() => setEnsembleId(ens.id)}
                  >
                    <strong>{ens.label}</strong>
                    <span>{ens.detail}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="landing-meta-grid">
              <label className="landing-field">
                <span>Doh (Key)</span>
                <select value={key} onChange={(e) => setKey(e.target.value as KeyName)}>
                  {KEY_NAMES.map((k) => (
                    <option key={k} value={k}>
                      {keyInfo(k).label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="landing-field">
                <span>Time</span>
                <select value={time} onChange={(e) => setTime(e.target.value)}>
                  {TIMES.map(([b, u]) => (
                    <option key={`${b}/${u}`} value={`${b}/${u}`}>
                      {b}/{u}
                    </option>
                  ))}
                </select>
              </label>
              <label className="landing-field">
                <span>Starting bars</span>
                <select value={bars} onChange={(e) => setBars(Number(e.target.value))}>
                  {BAR_CHOICES.map((n) => (
                    <option key={n} value={n}>
                      {n} bars
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="landing-actions">
              <button type="submit" className="primary-btn landing-cta">
                Create score
              </button>
              <button
                type="button"
                className="ghost-btn landing-tour-btn"
                onClick={() => onStart(buildOpts(), true)}
              >
                <Help width={15} height={15} />
                <span>Create with interactive walkthrough</span>
              </button>
            </div>

            <div className="landing-foot">
              <span>Or drag & drop any <code>.cantor</code> / <code>.solfa.txt</code> file anywhere on this page.</span>
            </div>
          </form>
        </motion.section>
      </main>
    </div>
  );
}
