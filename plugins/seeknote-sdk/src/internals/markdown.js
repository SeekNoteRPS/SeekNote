// Standalone Connector v1. No imports from the host or core internals.
const failure = (code, message) => Object.assign(new Error(message), { code });
export default {
  id: 'markdown', apiVersion: 1, extensions: ['.md', '.markdown'],
  async extract({ bytes }) {
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).replace(/^\uFEFF/, ''); }
    catch { throw failure('parse_failed', 'UTF-8 text required'); }
    const sections = [], headings = [];
    let lines = [], fence = null;
    const flush = () => {
      const body = lines.join('\n').trim();
      if (body) sections.push({ sectionPath: headings.filter(Boolean), text: body });
      lines = [];
    };
    for (const line of text.split(/\r?\n/)) {
      const marker = /^\s{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence) {
        lines.push(line);
        if (marker && marker[1][0] === fence.char && marker[1].length >= fence.length && !marker[2].trim()) fence = null;
        continue;
      }
      if (marker) { fence = { char: marker[1][0], length: marker[1].length }; lines.push(line); continue; }
      const heading = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/.exec(line);
      if (heading) {
        flush();
        const level = heading[1].length;
        headings.length = level;
        headings[level - 1] = heading[2].replace(/\{#[^}]*\}/g, '').replace(/<[^>]+>/g, '').replace(/[`*_]/g, '').trim();
      } else { lines.push(line); }
    }
    flush();
    if (!sections.length) throw failure('empty_document', 'No Markdown body text');
    return { sections };
  },
};
