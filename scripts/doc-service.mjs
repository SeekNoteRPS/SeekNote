import WordOleExtractor from 'word-extractor/lib/word-ole-extractor.js';
import BufferReader from 'word-extractor/lib/buffer-reader.js';
class CheckedWordExtractor extends WordOleExtractor {
  extractWordDocument(document, buffer) {
    if (buffer.length < 0x6c) throw Object.assign(new Error('Truncated DOC header'), { code: 'parse_failed' });
    if (buffer.readUInt16LE(0xA) & 0x8100) throw Object.assign(new Error('Encrypted DOC is not supported'), { code: 'encrypted_document' });
    return super.extractWordDocument(document, buffer);
  }
}
const MAX = 20 * 1024 ** 2;
export async function parseDoc(buffer) {
  if (buffer.subarray(0, 8).toString('hex') !== 'd0cf11e0a1b11ae1') throw Object.assign(new Error('Not a Word 97–2003 binary document'), { code: 'parse_failed' });
  const doc = await new CheckedWordExtractor().extract(new BufferReader(buffer));
  const sections = doc.getBody().split(/\r?\n/).map((text, index) => ({ text: text.trim(), sectionPath: [], source: { kind: 'doc', paragraph: index + 1 } })).filter((s) => s.text);
  if (!sections.length) throw Object.assign(new Error('No body text in DOC'), { code: 'empty_document' });
  return { sections };
}
export function docMiddleware(req, res, next = () => { }) {
  if (req.url?.split('?')[0] !== '/api/parse-doc') return next();
  const answer = (status, value) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); };
  // GET is a health check: the page marks .doc unavailable when this endpoint doesn't answer.
  if (req.method === 'GET') return answer(200, { ok: true, formats: ['.doc'] });
  if (req.method !== 'POST') return answer(405, { code: 'parse_failed', message: 'POST required' });
  if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}`) return answer(403, { code: 'parse_failed', message: 'Same-origin requests only' });
  let size = 0; const parts = []; let rejected = false;
  req.on('data', (part) => { size += part.length; if (size > MAX) { if (!rejected) answer(413, { code: 'file_too_large', message: 'DOC exceeds 20 MiB' }); rejected = true; } else if (!rejected) parts.push(part); });
  req.on('end', async () => {
    if (rejected) return;
    try { answer(200, await parseDoc(Buffer.concat(parts))); }
    catch (e) { answer(422, { code: e.code ?? (/encrypt|password/i.test(e.message) ? 'encrypted_document' : 'parse_failed'), message: e.message }); }
  });
}
