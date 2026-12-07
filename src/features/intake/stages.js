// What the page shows for one file's journey. Parse workers report read → parse → chunk
// (parent / child split with the tokenizer); the inference worker reports model → embed → write.
export const PIPELINE = ['read', 'parse', 'chunk', 'model', 'embed', 'write'];
const AFTER_PARSE = PIPELINE.indexOf('model');

// Being worked on right now (shows a progress bar).
export const isRunning = (item) => item?.status === 'parsing' || item?.status === 'embedding';

export function pipelineStage(item) {
  if (!item?.stage) return null;
  if (item.stage === 'refresh') return 'write';
  return item.stage;
}

// Per-stage state for the file in focus: done · current · waiting · error · cancelled · skipped · pending.
export function pipelineStates(item) {
  const states = Object.fromEntries(PIPELINE.map((stage) => [stage, 'pending']));
  if (!item) return states;
  if (item.status === 'done') return Object.fromEntries(PIPELINE.map((stage) => [stage, 'done']));
  if (item.status === 'duplicate') return Object.fromEntries(PIPELINE.map((stage, index) => [stage, index < AFTER_PARSE ? 'done' : 'skipped']));
  if (item.status === 'parsed') return Object.fromEntries(PIPELINE.map((stage, index) => [stage, index < AFTER_PARSE ? 'done' : index === AFTER_PARSE ? 'waiting' : 'pending']));
  const at = Math.max(0, PIPELINE.indexOf(pipelineStage(item)));
  const mark = isRunning(item) ? 'current' : item.status === 'cancelled' ? 'cancelled' : item.status === 'error' ? 'error' : 'pending';
  PIPELINE.forEach((stage, index) => { states[stage] = index < at ? 'done' : index === at ? mark : 'pending'; });
  return states;
}

// Fraction of the focused file, or null while its current stage has no known total.
export function itemFraction(item, download) {
  if (!item) return 0;
  if (item.status === 'done' || item.status === 'duplicate') return 1;
  if (!isRunning(item)) return 0;
  const stage = pipelineStage(item);
  if (stage === 'embed') return item.processed / item.chunks;
  if (stage === 'parse' && item.parsePages) return item.parsePage / item.parsePages;
  if (stage === 'model' && download?.total) return download.loaded / download.total;
  return null;
}
