import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from '../state/store';
import { exportDocTitle } from './files';
import { Close, Printer } from './icons';
import {
  DEFAULT_PDF_CONFIG,
  PAPER_MM,
  loadPdfConfig,
  pageMetrics,
  savePdfConfig,
} from './pdfConfig';
import type { PdfConfig, PdfDensity, PdfMargins, PdfMode, PdfOrientation, PdfPaper } from './pdfConfig';
import { PrintSheet } from './PrintSheet';
import { partColor } from './theme';

const BPL_OPTIONS = [3, 4, 5, 6, 8];

export function PdfExportDialog({
  initialMode,
  onClose,
}: {
  initialMode?: PdfMode;
  onClose: () => void;
}) {
  const score = useStore((s) => s.score);
  const built = useStore((s) => s.built);
  const analysis = useStore((s) => s.analysis);
  const editorPrefs = useStore((s) => s.prefs);

  const [config, setConfig] = useState<PdfConfig>(() => {
    const saved = loadPdfConfig();
    return initialMode ? { ...saved, mode: initialMode } : saved;
  });
  const [docName, setDocName] = useState(() => exportDocTitle(score));

  const [fitState, setFitState] = useState<{ key: string; scale: number; passes: number }>({
    key: '',
    scale: 1,
    passes: 0,
  });
  const [measuredHeight, setMeasuredHeight] = useState(0);
  const [previewZoom, setPreviewZoom] = useState(0.6);
  const [printing, setPrinting] = useState(false);

  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const printingRef = useRef(false);

  const { paper, orientation, margins } = config;
  const metrics = useMemo(
    () => pageMetrics({ paper, orientation, margins }),
    [paper, orientation, margins],
  );

  const layoutKey = useMemo(
    () =>
      JSON.stringify([
        config.mode,
        config.staffLayout,
        config.density,
        config.barsPerLine,
        config.fitOnePage,
        config.paper,
        config.orientation,
        config.margins,
        config.showHeader,
        config.showLyrics,
        config.showChords,
        config.showBarNumbers,
        config.showAnnotations,
        config.collapseEmptyParts,
        config.hiddenPartIds,
        config.footerNote,
        built.barCount,
        score.parts.length,
      ]),
    [config, built.barCount, score.parts.length],
  );

  // Open the modal once on mount.
  useEffect(() => {
    const dlg = dialogRef.current;
    if (dlg && !dlg.open) dlg.showModal();
  }, []);

  // Persist user's PDF preferences whenever they change.
  useEffect(() => {
    savePdfConfig(config);
  }, [config]);

  // Fit preview paper into the available right-hand stage width.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const update = () => {
      const availW = Math.max(240, stage.clientWidth - 40);
      const availH = Math.max(280, stage.clientHeight - 40);
      const zW = availW / metrics.pageWidthPx;
      const zH = availH / metrics.pageHeightPx;
      // Prefer full-width readability, but don't make a single page absurdly huge.
      setPreviewZoom(Math.max(0.28, Math.min(1, Math.max(zH * 0.96, zW * 0.85), zW)));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(stage);
    return () => ro.disconnect();
  }, [metrics.pageWidthPx, metrics.pageHeightPx]);

  const fitScale = fitState.key === layoutKey ? fitState.scale : 1;
  const effectiveScale = config.fitOnePage ? fitScale : config.scale / 100;

  const handleMeasure = useCallback(
    (heightPx: number) => {
      setMeasuredHeight(heightPx);
      if (!config.fitOnePage) return;
      const target = metrics.contentHeightPx - 8;
      if (heightPx <= target) return;
      setFitState((prev) => {
        const cur = prev.key === layoutKey ? prev : { key: layoutKey, scale: 1, passes: 0 };
        if (cur.passes >= 3) return prev;
        const next = Math.max(
          0.45,
          Math.min(1, Math.floor(cur.scale * (target / heightPx) * 1000) / 1000),
        );
        if (Math.abs(next - cur.scale) <= 0.008) return prev;
        return { key: layoutKey, scale: next, passes: cur.passes + 1 };
      });
    },
    [config.fitOnePage, layoutKey, metrics.contentHeightPx],
  );

  const pageCount = Math.max(
    1,
    measuredHeight > 0 ? Math.ceil((measuredHeight - 2) / metrics.contentHeightPx) : 1,
  );

  const patch = (partial: Partial<PdfConfig>) => setConfig((c) => ({ ...c, ...partial }));

  const togglePart = (partId: string) => {
    setConfig((c) => {
      const hidden = new Set(c.hiddenPartIds);
      if (hidden.has(partId)) {
        hidden.delete(partId);
      } else {
        // Keep at least one part visible.
        const visibleCount = score.parts.filter((p) => !hidden.has(p.id)).length;
        if (visibleCount <= 1) return c;
        hidden.add(partId);
      }
      return { ...c, hiddenPartIds: [...hidden] };
    });
  };

  const resetDefaults = () => {
    setConfig({
      ...DEFAULT_PDF_CONFIG,
      mode: config.mode,
      barsPerLine: editorPrefs.barsPerLine,
    });
  };

  const triggerPrint = useCallback(() => {
    if (printingRef.current) return;
    printingRef.current = true;
    setPrinting(true);
  }, []);

  // Mount portal, inject @page rules, close modal temporarily, and call window.print().
  useEffect(() => {
    if (!printing) return;
    const prevTitle = document.title;
    const styleEl = document.createElement('style');
    styleEl.id = 'cantor-page-style';
    const cssPaper = config.paper === 'a4' ? 'A4' : config.paper === 'letter' ? 'letter' : 'legal';
    styleEl.textContent = `@page { size: ${cssPaper} ${config.orientation}; margin: ${metrics.marginMm}mm; }`;
    document.head.appendChild(styleEl);
    document.body.dataset.printMode = 'custom';
    document.title = docName.trim() || exportDocTitle(score);

    const cleanup = () => {
      window.removeEventListener('afterprint', cleanup);
      styleEl.remove();
      delete document.body.dataset.printMode;
      document.title = prevTitle;
      printingRef.current = false;
      setPrinting(false);
      requestAnimationFrame(() => {
        if (dialogRef.current && !dialogRef.current.open) dialogRef.current.showModal();
      });
    };

    window.addEventListener('afterprint', cleanup);

    // Wait two frames so PrintSheet (including abcjs SVGs) finishes rendering inside the portal.
    let raf1 = 0;
    let raf2 = 0;
    raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        dialogRef.current?.close();
        window.print();
      });
    });

    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.removeEventListener('afterprint', cleanup);
      styleEl.remove();
      delete document.body.dataset.printMode;
      document.title = prevTitle;
      printingRef.current = false;
    };
  }, [printing, config.paper, config.orientation, metrics.marginMm, docName, score]);

  const totalPaperHeight = Math.max(
    metrics.pageHeightPx,
    measuredHeight + 2 * metrics.marginPx,
  );
  const paperLabel = `${PAPER_MM[config.paper].label} ${config.orientation === 'portrait' ? 'Portrait' : 'Landscape'}`;
  const scalePct = Math.round(effectiveScale * 100);
  const hiddenSet = new Set(config.hiddenPartIds);

  return (
    <>
      <dialog
        className="dialog pdf-dialog"
        ref={dialogRef}
        onClose={() => {
          if (printingRef.current) return;
          onClose();
        }}
        onKeyDown={(e) => {
          if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            triggerPrint();
          }
        }}
        aria-labelledby="pdf-title"
      >
        <div className="pdf-top">
          <div className="pdf-top-left">
            <h2 id="pdf-title">Export PDF / Print</h2>
            <span className="pdf-badge" data-one={pageCount === 1 || undefined}>
              {pageCount} {pageCount === 1 ? 'page' : 'pages'} · {paperLabel} · {scalePct}%
            </span>
          </div>
          <div className="pdf-top-actions">
            <button className="primary-btn" onClick={triggerPrint}>
              <Printer width={15} height={15} />
              <span>Print / Save PDF</span>
              <kbd>Ctrl ↵</kbd>
            </button>
            <button className="icon-btn" onClick={onClose} aria-label="Close">
              <Close />
            </button>
          </div>
        </div>

        <div className="pdf-body">
          <aside className="pdf-controls" aria-label="PDF customization options">
            {/* Format */}
            <div className="pdf-sec">
              <div className="pdf-sec-title">Format</div>
              <div className="seg pdf-seg-full" role="radiogroup" aria-label="Score view">
                {(
                  [
                    ['solfa', 'Sol-fa'],
                    ['staff', 'Staff'],
                    ['both', 'Both'],
                  ] as [PdfMode, string][]
                ).map(([v, l]) => (
                  <button
                    key={v}
                    role="radio"
                    aria-checked={config.mode === v}
                    onClick={() => patch({ mode: v })}
                  >
                    {l}
                  </button>
                ))}
              </div>
              {config.mode !== 'solfa' && (
                <div className="pdf-row">
                  <span>Staff style</span>
                  <div className="seg seg-sm" role="radiogroup" aria-label="Staff style">
                    <button
                      role="radio"
                      aria-checked={config.staffLayout === 'closed'}
                      onClick={() => patch({ staffLayout: 'closed' })}
                    >
                      Closed
                    </button>
                    <button
                      role="radio"
                      aria-checked={config.staffLayout === 'open'}
                      onClick={() => patch({ staffLayout: 'open' })}
                    >
                      Open
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Density & Fit */}
            <div className="pdf-sec">
              <div className="pdf-sec-title">Spacing & Fit</div>
              <div className="seg pdf-seg-full" role="radiogroup" aria-label="Density">
                {(
                  [
                    ['compact', 'Compact'],
                    ['standard', 'Standard'],
                    ['spacious', 'Spacious'],
                  ] as [PdfDensity, string][]
                ).map(([v, l]) => (
                  <button
                    key={v}
                    role="radio"
                    aria-checked={config.density === v}
                    onClick={() => patch({ density: v })}
                  >
                    {l}
                  </button>
                ))}
              </div>

              <div className="pdf-row">
                <span>Bars / line</span>
                <div className="pdf-pills">
                  {BPL_OPTIONS.map((n) => (
                    <button
                      key={n}
                      className="pdf-pill"
                      data-on={config.barsPerLine === n || undefined}
                      onClick={() => patch({ barsPerLine: n })}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>

              <label className="pdf-check pdf-check-strong">
                <input
                  type="checkbox"
                  checked={config.fitOnePage}
                  onChange={(e) => patch({ fitOnePage: e.target.checked })}
                />
                <span>Fit to 1 page</span>
                {config.fitOnePage && <em className="pdf-mono">{scalePct}%</em>}
              </label>

              {!config.fitOnePage && (
                <div className="pdf-row">
                  <span>Scale</span>
                  <div className="pdf-slider">
                    <input
                      type="range"
                      min={60}
                      max={120}
                      step={2}
                      value={config.scale}
                      onChange={(e) => patch({ scale: Number(e.target.value) })}
                    />
                    <em className="pdf-mono">{config.scale}%</em>
                  </div>
                </div>
              )}
            </div>

            {/* Page Setup */}
            <div className="pdf-sec">
              <div className="pdf-sec-title">Page</div>
              <div className="pdf-row">
                <span>Paper</span>
                <div className="seg seg-sm" role="radiogroup" aria-label="Paper size">
                  {(['a4', 'letter', 'legal'] as PdfPaper[]).map((p) => (
                    <button
                      key={p}
                      role="radio"
                      aria-checked={config.paper === p}
                      onClick={() => patch({ paper: p })}
                    >
                      {PAPER_MM[p].label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pdf-row">
                <span>Orientation</span>
                <div className="seg seg-sm" role="radiogroup" aria-label="Orientation">
                  {(
                    [
                      ['portrait', 'Portrait'],
                      ['landscape', 'Landscape'],
                    ] as [PdfOrientation, string][]
                  ).map(([v, l]) => (
                    <button
                      key={v}
                      role="radio"
                      aria-checked={config.orientation === v}
                      onClick={() => patch({ orientation: v })}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
              <div className="pdf-row">
                <span>Margins</span>
                <div className="seg seg-sm" role="radiogroup" aria-label="Margins">
                  {(
                    [
                      ['compact', '8mm'],
                      ['normal', '12mm'],
                      ['wide', '18mm'],
                    ] as [PdfMargins, string][]
                  ).map(([v, l]) => (
                    <button
                      key={v}
                      role="radio"
                      aria-checked={config.margins === v}
                      onClick={() => patch({ margins: v })}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Parts */}
            <div className="pdf-sec">
              <div className="pdf-sec-title">Parts</div>
              <div className="pdf-parts">
                {score.parts.map((p, pi) => {
                  const on = !hiddenSet.has(p.id);
                  return (
                    <button
                      key={p.id}
                      className="pdf-part-chip"
                      data-on={on || undefined}
                      style={{ '--part': partColor(pi) } as React.CSSProperties}
                      onClick={() => togglePart(p.id)}
                      title={`${on ? 'Hide' : 'Show'} ${p.name}`}
                    >
                      <span className="pdf-part-dot" />
                      <span>{p.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Details */}
            <div className="pdf-sec">
              <div className="pdf-sec-title">Elements</div>
              <div className="pdf-checks">
                <label className="pdf-check">
                  <input
                    type="checkbox"
                    checked={config.showHeader}
                    onChange={(e) => patch({ showHeader: e.target.checked })}
                  />
                  <span>Header</span>
                </label>
                <label className="pdf-check">
                  <input
                    type="checkbox"
                    checked={config.showLyrics}
                    onChange={(e) => patch({ showLyrics: e.target.checked })}
                  />
                  <span>Lyrics</span>
                </label>
                <label className="pdf-check">
                  <input
                    type="checkbox"
                    checked={config.showBarNumbers}
                    onChange={(e) => patch({ showBarNumbers: e.target.checked })}
                  />
                  <span>Bar numbers</span>
                </label>
                <label className="pdf-check">
                  <input
                    type="checkbox"
                    checked={config.showAnnotations}
                    onChange={(e) => patch({ showAnnotations: e.target.checked })}
                  />
                  <span>Markings</span>
                </label>
                {config.mode !== 'staff' && (
                  <>
                    <label className="pdf-check">
                      <input
                        type="checkbox"
                        checked={config.colorParts}
                        onChange={(e) => patch({ colorParts: e.target.checked })}
                      />
                      <span>Part colours</span>
                    </label>
                    <label className="pdf-check">
                      <input
                        type="checkbox"
                        checked={config.collapseEmptyParts}
                        onChange={(e) => patch({ collapseEmptyParts: e.target.checked })}
                      />
                      <span>Hide silent rows</span>
                    </label>
                  </>
                )}
              </div>

              {config.mode !== 'staff' && (
                <div className="pdf-row">
                  <span>Chords</span>
                  <div className="seg seg-sm" role="radiogroup" aria-label="Chords">
                    {(
                      [
                        ['off', 'Off'],
                        ['symbol', 'C G7'],
                        ['roman', 'I V7'],
                      ] as const
                    ).map(([v, l]) => (
                      <button
                        key={v}
                        role="radio"
                        aria-checked={config.showChords === v}
                        onClick={() => patch({ showChords: v })}
                      >
                        {l}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <label className="pdf-footer-field">
                <span>Document name (PDF filename)</span>
                <input
                  type="text"
                  value={docName}
                  onChange={(e) => setDocName(e.target.value)}
                  placeholder={exportDocTitle(score)}
                />
              </label>

              <label className="pdf-footer-field">
                <span>Footer note</span>
                <input
                  type="text"
                  value={config.footerNote}
                  onChange={(e) => patch({ footerNote: e.target.value })}
                  placeholder="Optional choir name, date, or note"
                />
              </label>

              <button className="pdf-reset" onClick={resetDefaults}>
                Reset to compact defaults
              </button>
            </div>
          </aside>

          {/* Live Paper Preview */}
          <div className="pdf-stage" ref={stageRef} aria-label="Live PDF preview">
            <div
              className="pdf-paper-shell"
              style={{
                width: `${metrics.pageWidthPx * previewZoom}px`,
                height: `${totalPaperHeight * previewZoom}px`,
              }}
            >
              <div
                className="pdf-paper"
                style={{
                  width: `${metrics.pageWidthPx}px`,
                  minHeight: `${metrics.pageHeightPx}px`,
                  padding: `${metrics.marginPx}px`,
                  transform: `scale(${previewZoom})`,
                  transformOrigin: 'top left',
                }}
              >
                <PrintSheet
                  score={score}
                  built={built}
                  analysis={analysis}
                  config={config}
                  scale={effectiveScale}
                  contentWidthPx={metrics.contentWidthPx}
                  onMeasure={handleMeasure}
                />

                {pageCount > 1 &&
                  Array.from({ length: pageCount - 1 }, (_, i) => (
                    <div
                      key={i}
                      className="pdf-page-break"
                      style={{ top: `${metrics.marginPx + (i + 1) * metrics.contentHeightPx}px` }}
                    >
                      <span>Page {i + 2}</span>
                    </div>
                  ))}
              </div>
            </div>
          </div>
        </div>
      </dialog>

      {printing &&
        createPortal(
          <div className="print-portal" aria-hidden="true">
            <PrintSheet
              score={score}
              built={built}
              analysis={analysis}
              config={config}
              scale={effectiveScale}
              contentWidthPx={metrics.contentWidthPx}
            />
          </div>,
          document.body,
        )}
    </>
  );
}
