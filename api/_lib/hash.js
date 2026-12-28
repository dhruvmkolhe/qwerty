// Image fingerprinting: SHA-256 of the raw bytes + perceptual hashes (pHash via DCT, dHash) computed with Sharp.
// If Sharp cannot be loaded in the runtime, we degrade honestly: only the byte hash is produced.
import crypto from 'node:crypto';

let _sharp;
export async function getSharp() {
  if (_sharp !== undefined) return _sharp;
  try {
    _sharp = (await import('sharp')).default;
  } catch {
    _sharp = null;
  }
  return _sharp;
}

export const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const POP = [0, 1, 1, 2, 1, 2, 2, 3, 1, 2, 2, 3, 2, 3, 3, 4];
const HEXV = new Uint8Array(128);
for (let i = 0; i < 16; i++) { HEXV['0123456789abcdef'.charCodeAt(i)] = i; HEXV['0123456789ABCDEF'.charCodeAt(i)] = i; }
// Hamming distance between two equal-length hex strings (table lookup, no parseInt).
export function hamming(a, b) {
  if (!a || !b || a.length !== b.length) return null;
  let d = 0;
  for (let i = 0; i < a.length; i++) d += POP[HEXV[a.charCodeAt(i)] ^ HEXV[b.charCodeAt(i)]];
  return d;
}

function bitsToHex(bits) {
  let hex = '';
  for (let i = 0; i < bits.length; i += 4) hex += (bits[i] * 8 + bits[i + 1] * 4 + bits[i + 2] * 2 + bits[i + 3]).toString(16);
  return hex;
}

const COS = Array.from({ length: 8 }, (_, u) => Array.from({ length: 32 }, (_, x) => Math.cos(((2 * x + 1) * u * Math.PI) / 64)));

export async function analyzeImage(buf) {
  const out = { available: false, sha256: sha256(buf), bytes: buf.length };
  const sharp = await getSharp();
  if (!sharp) return out;
  try {
    const meta = await sharp(buf).metadata();
    const swap = meta.orientation && meta.orientation >= 5;
    out.width = swap ? meta.height : meta.width;
    out.height = swap ? meta.width : meta.height;
    out.format = meta.format;

    const d = await sharp(buf).rotate().greyscale().resize(9, 8, { fit: 'fill' }).raw().toBuffer();
    const dbits = [];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) dbits.push(d[y * 9 + x] > d[y * 9 + x + 1] ? 1 : 0);
    out.dhash = bitsToHex(dbits);

    const p = await sharp(buf).rotate().greyscale().resize(32, 32, { fit: 'fill' }).raw().toBuffer();
    const coef = [];
    for (let v = 0; v < 8; v++) {
      for (let u = 0; u < 8; u++) {
        let s = 0;
        for (let y = 0; y < 32; y++) {
          const cy = COS[v][y];
          for (let x = 0; x < 32; x++) s += p[y * 32 + x] * COS[u][x] * cy;
        }
        coef.push(s);
      }
    }
    const sorted = coef.slice(1).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    out.phash = bitsToHex(coef.map((c, i) => (i === 0 ? 0 : c > median ? 1 : 0)));
    out.available = true;
  } catch (e) {
    out.error = String(e.message || e);
  }
  return out;
}
