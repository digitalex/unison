// GFM pipe tables for the Markdown renderer (#403). Pure parsing, no React,
// so it is testable with `node --test`.
//
// A table is a header row and a delimiter row with the same number of cells,
// followed by body rows up to a blank line or the start of another block. The
// delimiter row must contain a pipe and each of its cells is :?-+:? — one dash
// is enough (`| - |`, `|--:|`), while a bare `---` with no pipe stays a rule.
// Cells split on unescaped pipes; `\|` is a literal pipe in the cell text.

const DELIM_CELL = /^:?-+:?$/;

// splitRow splits a table row into trimmed cell strings, dropping one leading
// and one trailing pipe. Returns null when the line has no unescaped pipe.
export function splitRow(line) {
  const cells = [];
  let cur = "";
  let sawPipe = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "\\" && line[i + 1] === "|") {
      cur += "|";
      i++;
    } else if (c === "|") {
      sawPipe = true;
      cells.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  cells.push(cur);
  if (!sawPipe) return null;
  if (cells[0].trim() === "") cells.shift();
  if (cells.length > 0 && cells[cells.length - 1].trim() === "") cells.pop();
  return cells.map((s) => s.trim());
}

// parseDelimiter returns the column alignments ("left" | "center" | "right" |
// null) of a delimiter row, or null if the line is not one.
export function parseDelimiter(line) {
  if (!line.includes("|")) return null;
  const cells = splitRow(line);
  if (!cells || cells.length === 0) return null;
  const aligns = [];
  for (const cell of cells) {
    if (!DELIM_CELL.test(cell)) return null;
    const left = cell.startsWith(":");
    const right = cell.endsWith(":");
    aligns.push(left && right ? "center" : right ? "right" : left ? "left" : null);
  }
  return aligns;
}

// startsTable reports whether lines[i] and lines[i + 1] open a table.
export function startsTable(lines, i) {
  if (i + 1 >= lines.length || /^ {4}/.test(lines[i])) return false;
  const aligns = parseDelimiter(lines[i + 1]);
  if (!aligns) return false;
  const header = splitRow(lines[i]);
  return header !== null && header.length === aligns.length;
}

// parseTable reads a table starting at lines[start] (startsTable must hold).
// endsTable(line) reports whether a non-blank line starts another block.
// Body rows are padded or truncated to the header's width. Returns
// [{ type: "table", aligns, header, rows }, nextIndex].
export function parseTable(lines, start, endsTable) {
  const header = splitRow(lines[start]);
  const aligns = parseDelimiter(lines[start + 1]);
  const width = header.length;
  const rows = [];
  let i = start + 2;
  while (i < lines.length && lines[i].trim() !== "" && !endsTable(lines[i])) {
    const cells = splitRow(lines[i]) ?? [lines[i].trim()];
    const row = cells.slice(0, width);
    while (row.length < width) row.push("");
    rows.push(row);
    i++;
  }
  return [{ type: "table", aligns, header, rows }, i];
}
