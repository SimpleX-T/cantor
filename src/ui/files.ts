import { toAbc } from '../core/abc';
import {
  CANTOR_EXT,
  CANTOR_MIME,
  decodeCantorFile,
  encodeCantorFile,
  isCantorBinary,
} from '../core/cantorFile';
import { toMidi } from '../core/midi';
import { toMusicXml } from '../core/musicxml';
import { fromText, toText } from '../core/text';
import type { Score } from '../core/types';
import { useStore, validateScore } from '../state/store';
import { DEFAULT_PDF_CONFIG, loadPdfConfig, savePdfConfig } from './pdfConfig';
import { shareNativeFile } from './native';

/** Default exported document name combining piece title and composer. */
export function exportDocTitle(score: Pick<Score, 'title' | 'composer'>): string {
  const title = score.title.trim() || 'Untitled';
  const composer = score.composer.trim();
  return composer ? `${title} - ${composer}` : title;
}

const safeFilename = (s: string) =>
  s
    .replace(/[<>:"/\\|?*]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim() || 'Untitled';

async function save(data: Uint8Array | string, name: string, type: string) {
  if (await shareNativeFile(data, name, type)) return;
  const part: BlobPart = typeof data === 'string' ? data : (data.slice() as BlobPart);
  const url = URL.createObjectURL(new Blob([part], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function exportAs(kind: 'project' | 'text' | 'musicxml' | 'midi' | 'abc') {
  const { score, built, prefs, mix } = useStore.getState();
  const name = safeFilename(exportDocTitle(score));
  switch (kind) {
    case 'project': {
      const bytes = await encodeCantorFile({
        score,
        mix,
        pdf: loadPdfConfig() as unknown as Record<string, unknown>,
      });
      return save(bytes, `${name}${CANTOR_EXT}`, CANTOR_MIME);
    }
    case 'text':
      return save(toText(score, prefs.barsPerLine), `${name}.solfa.txt`, 'text/plain');
    case 'musicxml':
      return save(toMusicXml(score, built), `${name}.musicxml`, 'application/vnd.recordare.musicxml+xml');
    case 'midi':
      return save(toMidi(score, built), `${name}.mid`, 'audio/midi');
    case 'abc':
      return save(toAbc(score, built, { layout: prefs.layout, barsPerLine: prefs.barsPerLine }), `${name}.abc`, 'text/plain');
  }
}

/** Load a binary `.cantor` file, a legacy `.cantor.json`, or a sol-fa text file. */
export async function loadProjectFile(file: File): Promise<string | null> {
  const bytes = new Uint8Array(await file.arrayBuffer());

  if (isCantorBinary(bytes)) {
    try {
      const decoded = await decodeCantorFile(bytes);
      const score = validateScore(decoded.rawScore);
      if (!score) return 'That .cantor file doesn’t contain a valid score.';
      const st = useStore.getState();
      st.setScore(score);
      if (decoded.mix && typeof decoded.mix === 'object') {
        for (const [id, m] of Object.entries(decoded.mix)) {
          if (m && typeof m === 'object') st.setMix(id, m);
        }
      }
      if (decoded.pdf && typeof decoded.pdf === 'object') {
        savePdfConfig({ ...DEFAULT_PDF_CONFIG, ...decoded.pdf });
      }
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : 'Could not open that .cantor file.';
    }
  }

  if (file.name.toLowerCase().endsWith(CANTOR_EXT)) {
    return 'That .cantor file is damaged or not a valid Cantor score.';
  }

  const text = new TextDecoder().decode(bytes);
  let score: Score | null = null;
  try {
    score = validateScore(JSON.parse(text));
  } catch {
    const parsed = fromText(text);
    if (parsed.score.parts.length) score = parsed.score;
  }
  if (!score) return 'That file isn’t a .cantor score or sol-fa text.';
  useStore.getState().setScore(score);
  return null;
}

/** Open a `.cantor` score, legacy `.cantor.json`, or sol-fa text file. */
export function openFile(): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = `${CANTOR_EXT},.json,.txt,.solfa,${CANTOR_MIME},application/octet-stream,application/json,text/plain`;
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      resolve(await loadProjectFile(file));
    };
    input.click();
  });
}
