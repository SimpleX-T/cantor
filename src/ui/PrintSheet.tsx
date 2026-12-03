import abcjs from 'abcjs';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { Analysis } from '../core/analysis';
import { toAbc } from '../core/abc';
import { barToModel, lyricTokens, onsetIndex } from '../core/edit';
import { keyInfo } from '../core/pitch';
import type { BuiltScore } from '../core/timeline';
import type { Score, SolfaNote } from '../core/types';
import type { PdfConfig, PdfDensity } from './pdfConfig';
import { partColor } from './theme';

export interface PrintSheetProps {
  score: Score;
  built: BuiltScore;
  analysis: Analysis;
  config: PdfConfig;
  /** Effective scale multiplier (e.g. 1.0, or auto-fit scale < 1). */
  scale: number;
  /** Printable width in CSS px (pageWidthPx - 2 * marginPx). */
  contentWidthPx: number;
  /** Notifies caller whenever the rendered document height changes. */
  onMeasure?: (heightPx: number) => void;
}

const PRINT_ABC_FORMAT = {
  titlefont: '"Instrument Serif" 22',
  subtitlefont: '"Instrument Serif" 14',
  composerfont: '"Geist Variable" italic 10',
  vocalfont: '"Geist Variable" 10',
  annotationfont: '"Geist Variable" bold 10',
  voicefont: '"Geist Variable" 10',
  tempofont: '"Geist Variable" 10',
  measurefont: '"Geist Mono Variable" 8.5',
};

const STAFF_BASE_SCALE: Record<PdfDensity, { closed: number; open: number }> = {
  compact: { closed: 0.84, open: 0.7 },
  standard: { closed: 0.94, open: 0.82 },
  spacious: { closed: 1.06, open: 0.94 },
};

function PrintNoteGlyph({ note }: { note: SolfaNote }) {
  return (
    <span className="ps-ng">
      {note.syllable}
      {note.octave > 0 && <sup>{'′'.repeat(note.octave)}</sup>}
      {note.octave < 0 && <sub>{'‚'.repeat(-note.octave)}</sub>}
    </span>
  );
}

function PrintSyllable({ text }: { text: string | undefined }) {
  if (!text || text === '*') return null;
  if (text === '_') return <span className="ps-ext" />;
  if (text.endsWith('-')) {
    return (
      <>
        {text.slice(0, -1)}
        <span className="ps-hyph">-</span>
      </>
    );
  }
  return <>{text}</>;
}

function PrintSolfa({
  score,
  built,
  analysis,
  config,
  activeIndices,
}: {
  score: Score;
  built: BuiltScore;
  analysis: Analysis;
  config: PdfConfig;
  activeIndices: number[];
}) {
  const bpl = config.barsPerLine;
  const systems = useMemo(() => {
    const out: number[] = [];
    for (let b = 0; b < built.barCount; b += bpl) out.push(b);
    return out;
  }, [built.barCount, bpl]);

  const chordsByBar = useMemo(() => {
    const map = new Map<number, typeof analysis.chords>();
    for (const c of analysis.chords) {
      const list = map.get(c.bar) ?? [];
      list.push(c);
      map.set(c.bar, list);
    }
    return map;
  }, [analysis.chords]);

  return (
    <div className="ps-solfa" data-color={config.colorParts || undefined}>
      {systems.map((first) => {
        const count = Math.min(bpl, built.barCount - first);
        const bars = Array.from({ length: count }, (_, i) => first + i);
        const isFinalSystem = first + count >= built.barCount;

        const hasAnnotations =
          config.showAnnotations && bars.some((b) => (score.annotations[b] ?? '').trim().length > 0);
        const showSysHead = config.showBarNumbers || hasAnnotations;

        const visibleParts = activeIndices
          .map((pi) => {
            const part = score.parts[pi];
            const barData = bars.map((bar) => {
              const rawBar = part.bars[bar] ?? '';
              const rawLyr = part.lyrics[bar] ?? '';
              const model = barToModel(rawBar, score.beatsPerBar);
              const syllables = lyricTokens(rawLyr);
              const hasNotes = model.some((beat) => beat.some((t) => t.kind !== 'rest'));
              const hasSyl = syllables.some((s) => s && s !== '*');
              return { bar, model, syllables, hasNotes, hasSyl };
            });
            const hasContent = barData.some((d) => d.hasNotes || d.hasSyl);
            const hasLyrics = config.showLyrics && barData.some((d) => d.hasSyl);
            return { pi, part, barData, hasContent, hasLyrics };
          })
          .filter((row) => !config.collapseEmptyParts || row.hasContent);

        // If every part in this system is silent and collapseEmptyParts is on, keep the first active part as a rest bar.
        const rows =
          visibleParts.length > 0
            ? visibleParts
            : activeIndices.slice(0, 1).map((pi) => {
                const part = score.parts[pi];
                const barData = bars.map((bar) => ({
                  bar,
                  model: barToModel(part.bars[bar] ?? '', score.beatsPerBar),
                  syllables: [] as string[],
                  hasNotes: false,
                  hasSyl: false,
                }));
                return { pi, part, barData, hasContent: false, hasLyrics: false };
              });

        const hasChords =
          config.showChords !== 'off' && bars.some((b) => (chordsByBar.get(b)?.length ?? 0) > 0);

        return (
          <section
            className="ps-sys"
            key={first}
            style={{ '--cols': bpl } as React.CSSProperties}
          >
            {showSysHead && (
              <div className="ps-row ps-sys-head">
                <div className="ps-label-col" />
                {bars.map((bar) => {
                  const ann = config.showAnnotations ? (score.annotations[bar] ?? '').trim() : '';
                  return (
                    <div className="ps-bar-head" key={bar}>
                      {config.showBarNumbers && <span className="ps-bar-num">{bar + 1}</span>}
                      {ann && <span className="ps-bar-ann">{ann}</span>}
                    </div>
                  );
                })}
              </div>
            )}

            <div className="ps-sys-body">
              {rows.map(({ pi, part, barData, hasContent, hasLyrics }) => (
                <div
                  className="ps-row ps-part-row"
                  key={part.id}
                  data-lyrics={hasLyrics || undefined}
                  data-empty={!hasContent || undefined}
                  style={{ '--part': config.colorParts ? partColor(pi) : '#111111' } as React.CSSProperties}
                >
                  <div className="ps-label-col ps-part-label">{part.short}</div>
                  {barData.map(({ bar, model, syllables }, bi) => {
                    const isLastInSys = bi === barData.length - 1;
                    const isFinalBar = isFinalSystem && isLastInSys;
                    return (
                      <div
                        className="ps-bar"
                        key={bar}
                        data-last={isLastInSys || undefined}
                        data-final={isFinalBar || undefined}
                      >
                        {model.map((beat, bIdx) => (
                          <div className="ps-beat" key={bIdx}>
                            {beat.map((slot, sIdx) => {
                              const onset =
                                slot.kind === 'note'
                                  ? onsetIndex(model, { beat: bIdx, idx: sIdx })
                                  : -1;
                              return (
                                <div className="ps-slot" key={sIdx} style={{ flexGrow: slot.dur }}>
                                  <div className={`ps-cell ps-cell-${slot.kind}`}>
                                    {slot.kind === 'note' ? (
                                      <PrintNoteGlyph note={slot.note} />
                                    ) : slot.kind === 'hold' ? (
                                      <span className="ps-hold">–</span>
                                    ) : null}
                                  </div>
                                  {hasLyrics && (
                                    <div className="ps-syl">
                                      {onset >= 0 ? <PrintSyllable text={syllables[onset]} /> : null}
                                    </div>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        ))}
                      </div>
                    );
                  })}
                </div>
              ))}
            </div>

            {hasChords && (
              <div className="ps-row ps-chords">
                <div className="ps-label-col ps-chord-label">
                  {config.showChords === 'roman' ? 'fn' : 'ch'}
                </div>
                {bars.map((bar) => (
                  <div className="ps-chord-cell" key={bar}>
                    {(chordsByBar.get(bar) ?? []).map((c, ci, list) => (
                      <span
                        key={c.tick}
                        className="ps-chord"
                        style={{
                          left: `${(c.offset / built.barTicks) * 100}%`,
                          maxWidth: `${(((list[ci + 1]?.offset ?? built.barTicks) - c.offset) / built.barTicks) * 100}%`,
                        }}
                      >
                        {config.showChords === 'roman' ? c.roman : c.symbol}
                      </span>
                    ))}
                  </div>
                ))}
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}

function PrintStaff({
  score,
  built,
  config,
  activeIndices,
  scale,
  contentWidthPx,
  onRendered,
}: {
  score: Score;
  built: BuiltScore;
  config: PdfConfig;
  activeIndices: number[];
  scale: number;
  contentWidthPx: number;
  onRendered?: () => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);

  const abc = useMemo(
    () =>
      toAbc(score, built, {
        layout: config.staffLayout,
        barsPerLine: config.barsPerLine,
        partIndices: activeIndices,
        includeHeader: false,
        showLyrics: config.showLyrics,
        showAnnotations: config.showAnnotations,
        barNumbers: config.showBarNumbers ? 0 : false,
        density: config.density,
      }),
    [
      score,
      built,
      config.staffLayout,
      config.barsPerLine,
      activeIndices,
      config.showLyrics,
      config.showAnnotations,
      config.showBarNumbers,
      config.density,
    ],
  );

  const effectiveStaffScale = Math.max(
    0.36,
    STAFF_BASE_SCALE[config.density][config.staffLayout] * scale,
  );
  const staffwidth = Math.max(460, Math.round(contentWidthPx / effectiveStaffScale));

  useLayoutEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    el.innerHTML = '';
    try {
      abcjs.renderAbc(el, abc, {
        add_classes: true,
        oneSvgPerLine: true,
        responsive: 'resize',
        staffwidth,
        paddingtop: 0,
        paddingbottom: 2,
        paddingleft: 0,
        paddingright: 0,
        foregroundColor: '#111111',
        format: PRINT_ABC_FORMAT,
      });
    } catch {
      /* ignore engrave errors in preview */
    }
    onRendered?.();
  }, [abc, staffwidth, onRendered]);

  return <div ref={hostRef} className="ps-staff" />;
}

export function PrintSheet({
  score,
  built,
  analysis,
  config,
  scale,
  contentWidthPx,
  onMeasure,
}: PrintSheetProps) {
  const rootRef = useRef<HTMLDivElement>(null);

  const activeIndices = useMemo(() => {
    const hidden = new Set(config.hiddenPartIds);
    const kept = score.parts.map((p, i) => (hidden.has(p.id) ? -1 : i)).filter((i) => i >= 0);
    return kept.length > 0 ? kept : score.parts.map((_, i) => i);
  }, [score.parts, config.hiddenPartIds]);

  const measure = useMemo(
    () => () => {
      if (!onMeasure || !rootRef.current) return;
      onMeasure(rootRef.current.scrollHeight);
    },
    [onMeasure],
  );

  useLayoutEffect(() => {
    if (!onMeasure || !rootRef.current) return;
    const node = rootRef.current;
    const report = () => onMeasure(node.scrollHeight);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(node);
    return () => ro.disconnect();
  }, [onMeasure, config, scale, contentWidthPx, score, built]);

  // Re-measure once fonts finish loading so first open is exact.
  useEffect(() => {
    if (!onMeasure || !rootRef.current) return;
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive && rootRef.current) onMeasure(rootRef.current.scrollHeight);
    });
    return () => {
      alive = false;
    };
  }, [onMeasure]);

  const k = keyInfo(score.key);
  const footer = config.footerNote.trim();

  return (
    <div
      ref={rootRef}
      className="ps-doc"
      data-density={config.density}
      style={
        {
          '--ps-scale': scale,
          width: `${contentWidthPx}px`,
        } as React.CSSProperties
      }
    >
      {config.showHeader && (
        <header className="ps-head">
          <h1 className="ps-title">{score.title.trim() || 'Untitled'}</h1>
          <div className="ps-meta">
            <div className="ps-meta-left">
              <span>
                Doh is <b>{k.label}</b>
              </span>
              <span className="ps-dot">·</span>
              <span>
                {score.beatsPerBar}/{score.beatUnit}
              </span>
              <span className="ps-dot">·</span>
              <span>♩ = {score.tempo}</span>
            </div>
            {score.composer.trim() && <div className="ps-composer">{score.composer.trim()}</div>}
          </div>
        </header>
      )}

      {(config.mode === 'solfa' || config.mode === 'both') && (
        <PrintSolfa
          score={score}
          built={built}
          analysis={analysis}
          config={config}
          activeIndices={activeIndices}
        />
      )}

      {config.mode === 'both' && <div className="ps-section-label">Staff notation</div>}

      {(config.mode === 'staff' || config.mode === 'both') && (
        <PrintStaff
          score={score}
          built={built}
          config={config}
          activeIndices={activeIndices}
          scale={scale}
          contentWidthPx={contentWidthPx}
          onRendered={measure}
        />
      )}

      {footer && <footer className="ps-foot">{footer}</footer>}
    </div>
  );
}
