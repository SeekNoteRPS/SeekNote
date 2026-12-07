import WordOleExtractor from 'word-extractor/lib/word-ole-extractor.js';
import BufferReader from 'word-extractor/lib/buffer-reader.js';
class CheckedWordExtractor extends WordOleExtractor {
  extractWordDocument(document, buffer) {
    if (buffer.length < 0x6c) throw Object.assign(new Error('Truncated DOC header'), { code: 'parse_failed' });
    if (buffer.readUInt16LE(0xA) & 0x8100) throw Object.assign(new Error('Encrypted DOC is not supported'), { code: 'encrypted_document' });
    return super.extractWordDocument(document, buffer);
  }
}
export async function parseDoc(buffer) {
  if (buffer.subarray(0, 8).toString('hex') !== 'd0cf11e0a1b11ae1') throw Object.assign(new Error('Not a Word 97–2003 binary document'), { code: 'parse_failed' });
  const doc = await new CheckedWordExtractor().extract(new BufferReader(buffer));
  const sections = doc.getBody().split(/\r?\n/).map((text, index) => ({ text: text.trim(), sectionPath: [], source: { kind: 'doc', paragraph: index + 1 } })).filter((s) => s.text);
  if (!sections.length) throw Object.assign(new Error('No body text in DOC'), { code: 'empty_document' });
  return { sections };
}
