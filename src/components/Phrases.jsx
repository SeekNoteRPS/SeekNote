// CJK text has no spaces, so browsers may break a line in the middle of a word (e.g. "意|思").
// Copy marks natural phrase boundaries with "|"; each phrase becomes an inline-block so lines
// only break between phrases. A phrase longer than the line still wraps inside itself.
export function Phrases({ text }) {
  const parts = text.split('|');
  if (parts.length === 1) return text;
  return parts.map((part, index) => <span key={index} className="phrase">{part}</span>);
}
