import type { Score } from './types';

export const CANTOR_EXT = '.cantor';
export const CANTOR_MIME = 'application/vnd.cantor.score';

const MAGIC = new Uint8Array([0x43, 0x4e, 0x54, 0x52]); // "CNTR"
const FORMAT_VERSION = 1;
const FLAG_GZIP = 1;
const HEADER_LEN = 10; // 4 magic + 1 version + 1 flags + 4 crc32

export interface CantorBundle {
  score: Score;
  mix?: Record<string, { volume: number; muted: boolean; solo: boolean }>;
  pdf?: Record<string, unknown>;
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

async function gzip(input: Uint8Array): Promise<Uint8Array | null> {
  if (typeof CompressionStream === 'undefined') return null;
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const stream = new Blob([copy]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function gunzip(input: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot decompress .cantor files.');
  }
  const copy = new Uint8Array(input.byteLength);
  copy.set(input);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Check whether raw bytes start with the Cantor binary signature ("CNTR"). */
export function isCantorBinary(bytes: Uint8Array): boolean {
  if (bytes.byteLength < HEADER_LEN) return false;
  for (let i = 0; i < MAGIC.length; i++) {
    if (bytes[i] !== MAGIC[i]) return false;
  }
  return true;
}

/** Encode a Cantor score bundle into a compact, checksummed binary `.cantor` container. */
export async function encodeCantorFile(bundle: CantorBundle): Promise<Uint8Array> {
  const envelope = {
    format: 'cantor',
    v: FORMAT_VERSION,
    score: bundle.score,
    ...(bundle.mix && Object.keys(bundle.mix).length ? { mix: bundle.mix } : {}),
    ...(bundle.pdf ? { pdf: bundle.pdf } : {}),
  };
  const raw = new TextEncoder().encode(JSON.stringify(envelope));
  const checksum = crc32(raw);

  const compressed = await gzip(raw);
  const flags = compressed ? FLAG_GZIP : 0;
  const body = compressed ?? raw;

  const out = new Uint8Array(HEADER_LEN + body.byteLength);
  out.set(MAGIC, 0);
  out[4] = FORMAT_VERSION;
  out[5] = flags;
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  view.setUint32(6, checksum, false);
  out.set(body, HEADER_LEN);
  return out;
}

/** Decode and verify a binary `.cantor` container. Throws on invalid/corrupted input. */
export async function decodeCantorFile(bytes: Uint8Array): Promise<{
  rawScore: unknown;
  mix?: CantorBundle['mix'];
  pdf?: CantorBundle['pdf'];
}> {
  if (!isCantorBinary(bytes)) {
    throw new Error('Not a valid .cantor file.');
  }
  const version = bytes[4];
  if (version > FORMAT_VERSION) {
    throw new Error(`This .cantor file requires a newer version of Cantor (v${version}).`);
  }
  const flags = bytes[5];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const expectedCrc = view.getUint32(6, false);
  const body = bytes.subarray(HEADER_LEN);

  const raw = flags & FLAG_GZIP ? await gunzip(body) : body;
  if (crc32(raw) !== expectedCrc) {
    throw new Error('This .cantor file appears corrupted (checksum mismatch).');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new Error('This .cantor file could not be read.');
  }

  if (!parsed || typeof parsed !== 'object' || (parsed as { format?: unknown }).format !== 'cantor') {
    throw new Error('Not a valid .cantor project.');
  }
  const obj = parsed as { score?: unknown; mix?: CantorBundle['mix']; pdf?: CantorBundle['pdf'] };
  return { rawScore: obj.score, mix: obj.mix, pdf: obj.pdf };
}
