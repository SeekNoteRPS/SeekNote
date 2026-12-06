// Helpers for the line-numbered source view (features/results/viewers/CodeViewer.jsx).

// Highlighted HTML → one HTML string per line; spans open across a line break are closed at the
// end of the line and reopened on the next, so every line is valid on its own.
export function splitHtmlLines(html) {
  const lines = [];
  const open = [];
  let line = '';
  for (const part of html.split(/(<span[^>]*>|<\/span>|\n)/)) {
    if (!part) continue;
    if (part === '\n') {
      lines.push(line + '</span>'.repeat(open.length));
      line = open.join('');
    } else if (part.startsWith('<span')) { open.push(part); line += part; }
    else if (part === '</span>') { open.pop(); line += part; }
    else line += part;
  }
  lines.push(line + '</span>'.repeat(open.length));
  return lines;
}

// Lines that contain a matched passage: an explicit range (code chunks), else text search.
export function hitLines(lines, hits = []) {
  const set = new Set();
  for (const hit of hits) {
    const source = hit.source;
    if (source?.kind === 'code' && source.line) {
      for (let line = source.line; line <= (source.endLine ?? source.line); line++) set.add(line);
      continue;
    }
    const parts = (hit.clean ?? '').split(/(?<=[。！？!?；;])|(?<=[.](?=\s))|\n/u).map((s) => s.trim()).filter((s) => s.length >= 8);
    for (const part of parts) {
      const probe = part.slice(0, 60);
      const index = lines.findIndex((text) => text.includes(probe));
      if (index >= 0) set.add(index + 1);
    }
  }
  return set;
}
