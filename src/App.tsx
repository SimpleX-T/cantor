import { useEffect, useState } from 'react';
import { KEY_NAMES } from './core/types';
import type { KeyName } from './core/types';
import { keyInfo } from './core/pitch';
import { PART_PRESETS } from './core/presets';
import type { NewScoreOptions } from './core/presets';
import { useStore } from './state/store';
import type { View } from './state/store';
import { exportAs, loadProjectFile, openFile } from './ui/files';
import { Code, Download, Folder, Help, Mark, Printer, Redo, Spark, Undo } from './ui/icons';
import { Insights } from './ui/Insights';
import { LandingPage } from './ui/LandingPage';
import { Menu } from './ui/Menu';
import { initNativeShell } from './ui/native';
import { PdfExportDialog } from './ui/PdfExportDialog';
import type { PdfMode } from './ui/pdfConfig';
import { wirePlayback } from './ui/playback';
import { SolfaGrid } from './ui/SolfaGrid';
import { SourceDialog } from './ui/SourceDialog';
import { StaffView } from './ui/StaffView';
import { Transport } from './ui/Transport';
import { Walkthrough } from './ui/Walkthrough';

const TIMES: [number, 4 | 8][] = [[2, 4], [3, 4], [4, 4], [6, 8], [9, 8], [12, 8]];

function parseScoreSlugFromUrl(): string | null {
  if (typeof window === 'undefined') return null;
  const m = /^\/score\/([^/]+)\/?$/.exec(window.location.pathname);
  return m ? decodeURIComponent(m[1]) : null;
}

function setBrowserPath(path: string, replace = false) {
  if (typeof window === 'undefined') return;
  if (window.location.pathname === path) return;
  try {
    if (replace) window.history.replaceState(null, '', path);
    else window.history.pushState(null, '', path);
  } catch {
    /* ignore restricted history environments */
  }
}

function TopBar({
  onHome,
  onNewBlank,
  onOpenedFile,
  onSource,
  onPdf,
  onTour,
  onToast,
}: {
  onHome: () => void;
  onNewBlank: () => void;
  onOpenedFile: () => void;
  onSource: () => void;
  onPdf: (mode?: PdfMode) => void;
  onTour: () => void;
  onToast: (m: string) => void;
}) {
  const score = useStore((s) => s.score);
  const prefs = useStore((s) => s.prefs);
  const canUndo = useStore((s) => s.past.length > 0);
  const canRedo = useStore((s) => s.future.length > 0);
  const errorCount = useStore((s) => s.built.diagnostics.filter((d) => d.severity === 'error').length);
  const { setMeta, setPrefs, undo, redo, addPart } = useStore.getState();

  const views: [View, string][] = [['solfa', 'Sol-fa'], ['split', 'Both'], ['staff', 'Staff']];

  return (
    <header className="topbar">
      <button
        className="brand brand-btn"
        data-tour="brand-home"
        onClick={onHome}
        title="Back to Cantor start screen"
        aria-label="Back to Cantor start screen"
      >
        <Mark />
        <span className="wordmark">Cantor</span>
      </button>

      <div className="tb-wrap" data-tour="menu-file">
        <Menu
          label="File"
          icon={<Folder width={16} height={16} />}
          items={[
            { label: 'New blank score', onSelect: onNewBlank },
            { label: 'Start screen…', onSelect: onHome },
            {
              label: 'Open (.cantor, text)…',
              onSelect: () =>
                openFile().then((err) => {
                  if (err) onToast(err);
                  else onOpenedFile();
                }),
              divider: true,
            },
            { label: 'Save (.cantor)', hint: 'Ctrl S', onSelect: () => exportAs('project') },
            { label: 'Edit as text…', onSelect: onSource, divider: true },
            ...Object.entries(PART_PRESETS).map(([code, p], i) => ({
              label: `Add ${p.name.toLowerCase()} part`,
              onSelect: () => addPart(code),
              divider: i === 0,
            })),
          ]}
        />
      </div>

      <div className="tb-wrap" data-tour="menu-export">
        <Menu
          label="Export"
          icon={<Download width={16} height={16} />}
          items={[
            { label: 'Export PDF / Print…', hint: 'Ctrl P', onSelect: () => onPdf() },
            { label: 'PDF — sol-fa sheet…', onSelect: () => onPdf('solfa') },
            { label: 'PDF — staff notation…', onSelect: () => onPdf('staff') },
            { label: 'PDF — sol-fa + staff…', onSelect: () => onPdf('both') },
            { label: 'MusicXML (MuseScore, Sibelius, Finale)', onSelect: () => exportAs('musicxml'), divider: true },
            { label: 'MIDI', onSelect: () => exportAs('midi') },
            { label: 'ABC notation', onSelect: () => exportAs('abc') },
            { label: 'Sol-fa text', onSelect: () => exportAs('text') },
          ]}
        />
      </div>

      <div className="tb-sep" />

      <div className="tb-wrap" data-tour="undo-redo">
        <button className="icon-btn" onClick={undo} disabled={!canUndo} aria-label="Undo" title="Undo (Ctrl Z)">
          <Undo />
        </button>
        <button className="icon-btn" onClick={redo} disabled={!canRedo} aria-label="Redo" title="Redo (Ctrl Shift Z)">
          <Redo />
        </button>
      </div>

      <div className="tb-sep" />

      <div className="tb-wrap" data-tour="score-meta">
        <label className="tb-field" title="The key doh sits on — everything re-pitches">
          <span>Doh</span>
          <select value={score.key} onChange={(e) => setMeta({ key: e.target.value as KeyName })}>
            {KEY_NAMES.map((k) => (
              <option key={k} value={k}>
                {keyInfo(k).label}
              </option>
            ))}
          </select>
        </label>
        <label className="tb-field">
          <span>Time</span>
          <select
            value={`${score.beatsPerBar}/${score.beatUnit}`}
            onChange={(e) => {
              const [b, u] = e.target.value.split('/').map(Number);
              setMeta({ beatsPerBar: b, beatUnit: u as 4 | 8 });
            }}
          >
            {TIMES.map(([b, u]) => (
              <option key={`${b}/${u}`}>{`${b}/${u}`}</option>
            ))}
          </select>
        </label>
        <label className="tb-field" title="Bars per line on both views">
          <span>Bars/line</span>
          <select value={prefs.barsPerLine} onChange={(e) => setPrefs({ barsPerLine: Number(e.target.value) })}>
            {[2, 3, 4, 5, 6, 8].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </label>
      </div>

      <div className="tb-spacer" />

      <div className="tb-wrap" data-tour="view-controls">
        <div className="seg" role="radiogroup" aria-label="View">
          {views.map(([v, l]) => (
            <button key={v} role="radio" aria-checked={prefs.view === v} onClick={() => setPrefs({ view: v })}>
              {l}
            </button>
          ))}
        </div>
        {prefs.view !== 'solfa' && (
          <div className="seg seg-sm" role="radiogroup" aria-label="Staff layout">
            <button role="radio" aria-checked={prefs.layout === 'open'} onClick={() => setPrefs({ layout: 'open' })} title="One staff per part">
              Open
            </button>
            <button role="radio" aria-checked={prefs.layout === 'closed'} onClick={() => setPrefs({ layout: 'closed' })} title="SA on treble, TB on bass (hymn style)">
              Closed
            </button>
          </div>
        )}
      </div>

      <label className="tb-field" data-tour="chords-select">
        <span>Chords</span>
        <select value={prefs.showChords} onChange={(e) => setPrefs({ showChords: e.target.value as typeof prefs.showChords })}>
          <option value="symbol">C G7</option>
          <option value="roman">I V7</option>
          <option value="off">Off</option>
        </select>
      </label>

      <div className="tb-wrap" data-tour="quick-actions">
        <button className="icon-btn" onClick={() => onPdf()} aria-label="Export PDF or print" title="Export PDF / Print (Ctrl P)">
          <Printer />
        </button>
        <button className="icon-btn" onClick={onSource} aria-label="Edit as text" title="Edit as text">
          <Code />
        </button>
        <button
          className="icon-btn ins-toggle"
          data-on={prefs.insights || undefined}
          data-err={errorCount > 0 || undefined}
          onClick={() => setPrefs({ insights: !prefs.insights })}
          aria-label="Check & guide panel"
          title="Check & guide"
        >
          <Spark />
        </button>
        <button className="icon-btn" onClick={onTour} aria-label="Interactive walkthrough" title="Interactive walkthrough">
          <Help />
        </button>
      </div>
    </header>
  );
}

export default function App() {
  const view = useStore((s) => s.prefs.view);
  const insights = useStore((s) => s.prefs.insights);
  const activeSlug = useStore((s) => s.score.slug);

  const [initialRoute] = useState<{ screen: 'landing' | 'studio'; missingSlug: string | null }>(() => {
    const urlSlug = parseScoreSlugFromUrl();
    if (!urlSlug) return { screen: 'landing', missingSlug: null };
    const found = useStore.getState().openScoreBySlug(urlSlug);
    if (found) {
      setBrowserPath(`/score/${encodeURIComponent(found.slug)}`, true);
      return { screen: 'studio', missingSlug: null };
    }
    setBrowserPath('/', true);
    return { screen: 'landing', missingSlug: urlSlug };
  });

  const [screen, setScreen] = useState<'landing' | 'studio'>(initialRoute.screen);
  const [tourOpen, setTourOpen] = useState(false);
  const [source, setSource] = useState(false);
  const [pdfOpen, setPdfOpen] = useState<{ mode?: PdfMode } | null>(null);
  const [draggingFile, setDraggingFile] = useState(false);
  const [toast, setToast] = useState<string | null>(
    initialRoute.missingSlug ? `Score “${initialRoute.missingSlug}” wasn’t found in this browser.` : null,
  );

  const goToScore = (slug: string, replace = false) => {
    setScreen('studio');
    setBrowserPath(`/score/${encodeURIComponent(slug)}`, replace);
  };

  const goHome = () => {
    setTourOpen(false);
    setScreen('landing');
    setBrowserPath('/');
  };

  // Keep browser URL in sync when the user renames the piece title (which updates its slug).
  useEffect(() => {
    if (screen !== 'studio') return;
    setBrowserPath(`/score/${encodeURIComponent(activeSlug)}`, true);
  }, [screen, activeSlug]);

  // Handle browser Back / Forward navigation between `/` and `/score/:slug`.
  useEffect(() => {
    const onPop = () => {
      const slug = parseScoreSlugFromUrl();
      if (!slug) {
        setTourOpen(false);
        setScreen('landing');
        return;
      }
      const loaded = useStore.getState().openScoreBySlug(slug);
      if (loaded) setScreen('studio');
      else {
        setScreen('landing');
        setBrowserPath('/', true);
      }
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  useEffect(() => wirePlayback(), []);
  useEffect(
    () =>
      initNativeShell((file) => {
        loadProjectFile(file).then((err) => {
          if (err) setToast(err);
          else {
            goToScore(useStore.getState().score.slug);
            setToast(`Opened “${file.name}”`);
          }
        });
      }),
    [],
  );
  useEffect(() => {
    const onOpenPdf = () => {
      if (screen === 'studio') setPdfOpen({});
    };
    window.addEventListener('cantor:open-pdf', onOpenPdf);
    return () => window.removeEventListener('cantor:open-pdf', onOpenPdf);
  }, [screen]);

  // Open `.cantor` files dropped anywhere onto the app window (from landing or studio).
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes('Files') ?? false;
    const onEnter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth += 1;
      setDraggingFile(true);
    };
    const onOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
    };
    const onLeave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setDraggingFile(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0;
      setDraggingFile(false);
      const file = e.dataTransfer?.files?.[0];
      if (!file) return;
      loadProjectFile(file).then((err) => {
        if (err) setToast(err);
        else {
          goToScore(useStore.getState().score.slug);
          setToast(`Opened “${file.name}”`);
        }
      });
    };
    window.addEventListener('dragenter', onEnter);
    window.addEventListener('dragover', onOver);
    window.addEventListener('dragleave', onLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onEnter);
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('dragleave', onLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, []);

  // PWA File Handling API: open `.cantor` files double-clicked from the OS.
  useEffect(() => {
    const lq = (
      window as Window & {
        launchQueue?: { setConsumer: (cb: (params: { files?: { getFile: () => Promise<File> }[] }) => void) => void };
      }
    ).launchQueue;
    if (!lq) return;
    lq.setConsumer(async (params) => {
      const handle = params.files?.[0];
      if (!handle) return;
      const file = await handle.getFile();
      const err = await loadProjectFile(file);
      if (err) setToast(err);
      else goToScore(useStore.getState().score.slug);
    });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const startFresh = (opts: NewScoreOptions, withTour: boolean) => {
    const created = useStore.getState().newScore(opts);
    goToScore(created.slug);
    if (withTour) setTourOpen(true);
  };

  const openSaved = (slug: string) => {
    const loaded = useStore.getState().openScoreBySlug(slug);
    if (loaded) goToScore(loaded.slug);
  };

  return (
    <>
      {screen === 'landing' ? (
        <LandingPage
          onStart={startFresh}
          onOpenSaved={openSaved}
          onOpenedFile={() => goToScore(useStore.getState().score.slug)}
          onToast={setToast}
        />
      ) : (
        <div className="app" data-view={view} data-insights={insights || undefined}>
          <TopBar
            onHome={goHome}
            onNewBlank={() => startFresh({}, false)}
            onOpenedFile={() => goToScore(useStore.getState().score.slug)}
            onSource={() => setSource(true)}
            onPdf={(mode) => setPdfOpen({ mode })}
            onTour={() => setTourOpen(true)}
            onToast={setToast}
          />
          <main className="workspace">
            <section className="pane pane-solfa" aria-label="Sol-fa editor">
              <div className="pane-scroll">
                <SolfaGrid />
              </div>
            </section>
            <section className="pane pane-staff" data-tour="staff-pane" aria-label="Staff notation">
              <div className="pane-scroll">
                <StaffView />
              </div>
            </section>
            {insights && <Insights />}
          </main>
          <Transport />
          {source && <SourceDialog onClose={() => setSource(false)} />}
          {pdfOpen && <PdfExportDialog initialMode={pdfOpen.mode} onClose={() => setPdfOpen(null)} />}
          {tourOpen && <Walkthrough onClose={() => setTourOpen(false)} />}
        </div>
      )}

      {draggingFile && (
        <div className="drop-scrim" aria-live="polite">
          <div className="drop-card">
            <strong>Drop to open in Cantor</strong>
            <span>Supports .cantor scores and sol-fa text</span>
          </div>
        </div>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
