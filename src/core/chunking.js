import { KnowledgeError } from './contracts.js';

// Character boundaries preserve the original text. Token counts include the E5 prefix
// and special tokens. Zero overlap really means zero overlap.
export function chunkText(text, { maxChars = 1000, overlapChars = 0, countTokens = (s) => [...s].length, maxTokens = 480 } = {}) {
  if (!Number.isInteger(maxChars) || maxChars < 1 || !Number.isInteger(overlapChars) || overlapChars < 0 || overlapChars >= maxChars
      || !Number.isInteger(maxTokens) || maxTokens < 1) throw new KnowledgeError('invalid_chunk_config', 'Invalid chunk limits');
  const chars = [...text];
  const chunks = [];
  let start = 0;
  while (start < chars.length) {
    let end = Math.min(chars.length, start + maxChars);
    if (countTokens(chars.slice(start, end).join('')) > maxTokens) {
      let low = start + 1, high = end;
      while (low < high) {
        const mid = Math.ceil((low + high) / 2);
        if (countTokens(chars.slice(start, mid).join('')) <= maxTokens) low = mid;
        else high = mid - 1;
      }
      end = low;
    }
    const value = chars.slice(start, end).join('');
    if (countTokens(value) > maxTokens) throw new KnowledgeError('token_limit', 'Single character exceeds token limit');
    chunks.push({ text: value, start, end });
    if (end === chars.length) break;
    start = Math.max(start + 1, end - overlapChars);
  }
  return chunks;
}
