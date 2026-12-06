// Source code → blocks of up to 40 lines / 1600 characters, cut at a blank line where one
// falls in the last two thirds of the block. Shared by code files and notebook code cells.
// Returns [{ start, end }]: 0-based first line, exclusive end.
const BLOCK_LINES = 40;
const BLOCK_CHARS = 1600;

export function codeBlocks(lines) {
  const blocks = [];
  let start = 0;
  while (start < lines.length) {
    let end = start;
    let chars = 0;
    // Grow to the limit, then step back to the last blank line inside the block if there is one.
    while (end < lines.length && end - start < BLOCK_LINES && chars + lines[end].length <= BLOCK_CHARS) { chars += lines[end].length + 1; end += 1; }
    if (end === start) end = start + 1;
    if (end < lines.length) {
      const blank = lines.slice(start, end).map((line) => !line.trim()).lastIndexOf(true);
      if (blank > BLOCK_LINES / 3) end = start + blank + 1;
    }
    blocks.push({ start, end });
    start = end;
  }
  return blocks;
}
