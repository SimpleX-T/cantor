export type PdfMode = 'solfa' | 'staff' | 'both';
export type PdfDensity = 'compact' | 'standard' | 'spacious';
export type PdfPaper = 'a4' | 'letter' | 'legal';
export type PdfOrientation = 'portrait' | 'landscape';
export type PdfMargins = 'compact' | 'normal' | 'wide';

export interface PdfConfig {
  mode: PdfMode;
  staffLayout: 'open' | 'closed';
  density: PdfDensity;
  barsPerLine: number;
  fitOnePage: boolean;
  /** Manual scale percentage (60..120), used when fitOnePage is false. */
  scale: number;
  paper: PdfPaper;
  orientation: PdfOrientation;
  margins: PdfMargins;
  showHeader: boolean;
  showLyrics: boolean;
  showChords: 'off' | 'symbol' | 'roman';
  showBarNumbers: boolean;
  showAnnotations: boolean;
  colorParts: boolean;
  collapseEmptyParts: boolean;
  /** Part IDs excluded from the exported PDF. */
  hiddenPartIds: string[];
  footerNote: string;
}

const STORAGE_KEY = 'cantor:pdf:v1';

export const PX_PER_MM = 96 / 25.4;

export const PAPER_MM: Record<PdfPaper, { w: number; h: number; label: string }> = {
  a4: { w: 210, h: 297, label: 'A4' },
  letter: { w: 215.9, h: 279.4, label: 'Letter' },
  legal: { w: 215.9, h: 355.6, label: 'Legal' },
};

export const MARGIN_MM: Record<PdfMargins, number> = {
  compact: 8,
  normal: 12,
  wide: 18,
};

export const DEFAULT_PDF_CONFIG: PdfConfig = {
  mode: 'solfa',
  staffLayout: 'closed',
  density: 'compact',
  barsPerLine: 5,
  fitOnePage: true,
  scale: 100,
  paper: 'a4',
  orientation: 'portrait',
  margins: 'compact',
  showHeader: true,
  showLyrics: true,
  showChords: 'off',
  showBarNumbers: true,
  showAnnotations: true,
  colorParts: false,
  collapseEmptyParts: false,
  hiddenPartIds: [],
  footerNote: '',
};

export function loadPdfConfig(): PdfConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULT_PDF_CONFIG, ...JSON.parse(raw) };
  } catch {
    /* ignore storage errors */
  }
  return { ...DEFAULT_PDF_CONFIG };
}

export function savePdfConfig(config: PdfConfig) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch {
    /* ignore storage errors */
  }
}

export interface PageMetrics {
  pageWidthMm: number;
  pageHeightMm: number;
  marginMm: number;
  pageWidthPx: number;
  pageHeightPx: number;
  marginPx: number;
  contentWidthPx: number;
  contentHeightPx: number;
}

export function pageMetrics(config: Pick<PdfConfig, 'paper' | 'orientation' | 'margins'>): PageMetrics {
  const base = PAPER_MM[config.paper];
  const pageWidthMm = config.orientation === 'landscape' ? base.h : base.w;
  const pageHeightMm = config.orientation === 'landscape' ? base.w : base.h;
  const marginMm = MARGIN_MM[config.margins];
  const pageWidthPx = pageWidthMm * PX_PER_MM;
  const pageHeightPx = pageHeightMm * PX_PER_MM;
  const marginPx = marginMm * PX_PER_MM;
  return {
    pageWidthMm,
    pageHeightMm,
    marginMm,
    pageWidthPx,
    pageHeightPx,
    marginPx,
    contentWidthPx: pageWidthPx - 2 * marginPx,
    contentHeightPx: pageHeightPx - 2 * marginPx,
  };
}
