// Collapsible <details> blocks for the Markdown renderer (#474). Pure
// parsing, no React, so it is testable with `node --test`.
//
// A block opens with `<details>` or `<details open>` at the start of a line
// and closes with a `</details>` line, counting nested openers in between and
// skipping fenced code. An optional `<summary>…</summary>` may follow the
// opener on the same line or on the next lines (one or several). Tags take
// no attributes except a bare `open` on <details>: anything else, an unclosed
// block or a malformed summary is not a match, so the caller renders the
// lines as ordinary text and nothing after them is swallowed.

const OPEN = /^\s{0,3}<details(\s+open)?\s*>(.*)$/i;
const ANY_OPEN = /^\s{0,3}<details(?:[\s>]|$)/i;
const CLOSE = /^\s{0,3}<\/details\s*>\s*$/i;
const SUMMARY_OPEN = /^\s*<summary\s*>/i;
const SUMMARY_CLOSE = /<\/summary\s*>/i;
const FENCE_LINE = /^\s{0,3}(`{3,}|~{3,})/;
const MAX_SUMMARY_LINES = 10;

// startsDetails says whether a line opens a details block (so a paragraph
// stops before it). It does not check that the block is closed.
export function startsDetails(line) {
  return OPEN.test(line);
}

// matchDetails reads a details block starting at lines[start]. It returns
// { open, summary, body, next } (body: the content lines; next: the index
// after the closing line), or null when there is no well-formed block.
export function matchDetails(lines, start) {
  const opener = lines[start]?.match(OPEN);
  if (!opener) return null;
  const open = Boolean(opener[1]);
  let i = start + 1;
  let rest = opener[2].trim();
  if (rest === "") {
    while (i < lines.length && lines[i].trim() === "") i++;
    if (i < lines.length && SUMMARY_OPEN.test(lines[i])) rest = lines[i++].trim();
    else i = start + 1;
  }

  let summary = null;
  const body = [];
  if (rest !== "") {
    const s = SUMMARY_OPEN.exec(rest);
    if (!s) return null; // text or another tag on the opener line
    let text = rest.slice(s[0].length);
    let close = SUMMARY_CLOSE.exec(text);
    let taken = 0;
    while (!close) {
      if (i >= lines.length || taken >= MAX_SUMMARY_LINES || CLOSE.test(lines[i])) return null;
      text += " " + lines[i++].trim();
      taken++;
      close = SUMMARY_CLOSE.exec(text);
    }
    summary = text.slice(0, close.index).trim();
    if (/<\/?(?:details|summary)\b/i.test(summary)) return null;
    const after = text.slice(close.index + close[0].length).trim();
    if (CLOSE.test(after)) return { open, summary, body, next: i };
    if (after !== "") body.push(after);
  }

  let nested = 0;
  let fence = null;
  for (; i < lines.length; i++) {
    const line = lines[i];
    const f = line.match(FENCE_LINE);
    if (fence) {
      const t = line.trim();
      if (t.length >= fence.length && [...t].every((c) => c === fence[0])) fence = null;
      body.push(line);
      continue;
    }
    if (f) {
      fence = f[1];
      body.push(line);
      continue;
    }
    if (CLOSE.test(line)) {
      if (nested === 0) return { open, summary, body, next: i + 1 };
      nested--;
    } else if (ANY_OPEN.test(line)) {
      nested++;
    }
    body.push(line);
  }
  return null;
}
