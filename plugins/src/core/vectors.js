import { KnowledgeError } from './contracts.js';

// Keeps the first `dims` values of an embedding (all of them by default) and L2-normalizes, so
// the dot product of two results is exactly their cosine similarity. A smaller `dims` is a
// Matryoshka truncation.
export function matryoshka(vector, dims = vector?.length ?? 0) {
  if (!vector || vector.length < dims) throw new KnowledgeError('invalid_embedding', 'Embedding shorter than target dimensions');
  const out = new Float32Array(dims);
  let sum = 0;
  for (let i = 0; i < dims; i++) {
    const value = vector[i];
    if (!Number.isFinite(value)) throw new KnowledgeError('invalid_embedding', 'Embedding contains NaN or Infinity');
    out[i] = value;
    sum += value * value;
  }
  const norm = Math.sqrt(sum);
  if (!norm) throw new KnowledgeError('invalid_embedding', 'Zero embedding');
  for (let i = 0; i < dims; i++) out[i] /= norm;
  return out;
}

export function dot(a, b, offset = 0) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[offset + i];
  return sum;
}

export const sigmoid = (x) => 1 / (1 + Math.exp(-x));

// Float32 vectors ↔ SQLite BLOB bytes (little-endian, 4 bytes per value).
export const toBlob = (vector) => new Uint8Array(Float32Array.from(vector).buffer);
export const fromBlob = (bytes) => new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength));
