// Performance log: every real measurement becomes one entry, kept locally (newest first, up
// to LIMIT). The page shows recent entries for inspecting single runs and exports the full log
// as CSV. Aggregates (medians, cold vs warm, quantization comparisons) belong to a controlled
// test run with fixed device / browser / corpus / settings, not to this log.
//
// stage           what `ms` covers                                         extra fields
// model.download  fetching weights + tokenizer into Cache Storage           bytes
// model.read      reading the cached model files back                      bytes
// model.load      creating the inference session
// doc.embed       chunking + passage embedding of one import               items (chunks)
// index.write     committing one document to the in-memory index           items
// query.embed     embedding one query
// db.search       one cosine-similarity search in the active space
// query.total     submit → results ready to display
// Every entry also carries backend and precision.
export const STAGES = ['model.download', 'model.load', 'doc.embed', 'index.write', 'query.lexical', 'query.embed', 'db.search', 'query.fused', 'query.rerank', 'query.total'];
const STORAGE_KEY = 'seeknote:perf-log';
const LIMIT = 500;
const listeners = new Set();

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return Array.isArray(saved) ? saved : [];
  } catch {
    return [];
  }
}

let entries = typeof localStorage === 'undefined' ? [] : load();

function persist() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries)); } catch { /* quota or private mode */ }
  listeners.forEach((listener) => listener());
}

export const getEntries = () => entries;
export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

// Inside the engine worker there is no localStorage: entries are forwarded to the page instead.
let sink = null;
export function setRecordSink(next) { sink = next; }
// entry: { stage, ms, backend, precision, bytes?, items?, space? }
export function record(entry) {
  if (sink) { sink(entry); return; }
  entries = [{ id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, at: Date.now(), ...entry }, ...entries].slice(0, LIMIT);
  persist();
}

export function clear() {
  entries = [];
  persist();
}

const CSV_COLUMNS = ['time', 'stage', 'ms', 'backend', 'precision', 'bytes', 'items', 'space'];

// Chronological CSV of the full log (oldest first).
export function toCsv(list = entries) {
  const rows = [...list].reverse().map((entry) => [new Date(entry.at).toISOString(), entry.stage, entry.ms.toFixed(1), entry.backend ?? '', entry.precision ?? '', entry.bytes ?? '', entry.items ?? '', entry.space ?? '']);
  return [CSV_COLUMNS, ...rows].map((row) => row.join(',')).join('\n');
}
