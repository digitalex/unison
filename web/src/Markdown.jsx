import { Fragment, memo } from "react";
import { ChevronRight } from "lucide-react";
import { sameParticipantDirectory } from "./backlogFormat.js";
import { MdImage, imagePath } from "./images.jsx";
import LatexMath from "./math.jsx";
import { matchMention, participantTooltip, refersToPR, useMentions } from "./mentions.jsx";
import { compactPRUrl, matchRepoRef, repoRefHref, singleRepoPRHref } from "./prRefs.js";
import { itemLink, spaLink } from "./nav.js";
import { parseTable, startsTable } from "./mdTable.js";
import { matchDetails, startsDetails } from "./mdDetails.js";
import CodeCopyButton from "./ui/CodeCopyButton.jsx";
import TableFrame from "./ui/TableFrame.jsx";

export { refersToPR };

// A small Markdown renderer for chat. It builds React elements only — no
// HTML strings, no dangerouslySetInnerHTML — so raw HTML in a message stays
// literal text, and link hrefs are restricted to http(s) and mailto.
//
// Blocks: paragraphs (single newlines are line breaks, as in chat), fenced
// code (with a copy button, #463), <details> collapsible blocks (#474), > quotes, - * + and 1. lists (one nested level), # to ### headings
// (rendered small), --- rules and GFM pipe tables (#403). Inline: **bold** __bold__ *italic*
// _italic_ ~~strike~~ `code` [text](url), ![alt](workspace image path)
// (uploaded images only, #292), bare URLs, @mentions, #N backlog
// item references (links that open the item, #98; a reference to the
// current item reads "#N (this item)", #467) and backslash escapes. Unclosed markers render literally. Every scan is linear-time
// (closing-marker searches are memoized), and nesting depth is capped.

const MAX_DEPTH = 4;

export function markdownPropsEqual(prev, next) {
  if (prev.text !== next.text || Boolean(prev.tableTools) !== Boolean(next.tableTools)) return false;
  const s = String(next.text ?? "");
  if (
    s.includes("#") &&
    (prev.itemsByNumber !== next.itemsByNumber || prev.currentItemNumber !== next.currentItemNumber)
  ) {
    return false;
  }
  // Pull request references (#472) only appear in text with a "#" or "/pull/".
  if ((s.includes("#") || s.includes("/pull/")) && prev.prContext !== next.prContext) return false;
  if (s.includes("@")) {
    return (
      prev.me?.id === next.me?.id &&
      prev.onMentionClick === next.onMentionClick &&
      sameParticipantDirectory(prev.participants, next.participants)
    );
  }
  return true;
}

const MarkdownContent = memo(function MarkdownContent({
  text,
  participants,
  itemsByNumber,
  currentItemNumber,
  prContext,
  tableTools,
  me,
  onMentionClick,
}) {
  return (
    <div className="md">
      {renderBlocks(parseBlocks(String(text ?? "").replace(/\r\n?/g, "\n").split("\n"), 0, { tables: 0 }), {
        participants,
        itemsByNumber,
        currentItemNumber: Number(currentItemNumber) || 0,
        prContext,
        tableTools: Boolean(tableTools),
        me,
        onMentionClick,
      })}
    </div>
  );
}, markdownPropsEqual);

// currentItemNumber (#467) is the number of the backlog item the text
// belongs to (its description, comments, close note or linked chat); a #N
// reference to that item renders as "#N (this item)".
// tableTools (#475) gives wide tables overflow cues and an expand view; the
// artifact viewer turns it on.
export default function Markdown({ text, currentItemNumber, tableTools }) {
  const mentions = useMentions();
  return (
    <MarkdownContent
      text={text}
      participants={mentions.participants}
      itemsByNumber={mentions.itemsByNumber}
      currentItemNumber={currentItemNumber}
      prContext={mentions.prContext}
      tableTools={tableTools}
      me={mentions.me}
      onMentionClick={mentions.onMentionClick}
    />
  );
}

export const MemoMarkdown = memo(Markdown);

// ---- Blocks ----

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const MATH_OPEN = /^ {0,3}\$\$(.*)$/;
const MATH_CLOSE = /^ {0,3}\$\$[ \t]*$/;
const HEADING = /^ {0,3}(#{1,3})(?:[ \t]+|$)/;
const QUOTE = /^ {0,3}> ?/;
const LIST_ITEM = /^( *)([-*+]|\d{1,9}[.)])[ \t]+/;

function isRule(line) {
  const s = line.replace(/[ \t]/g, "");
  return s.length >= 3 && (/^-+$/.test(s) || /^\*+$/.test(s) || /^_+$/.test(s)) && /^ {0,3}[-*_]/.test(line);
}

function startsMathBlock(line) {
  const m = line.match(MATH_OPEN);
  if (!m) return false;
  const rest = m[1].trim();
  if (rest === "") return true;
  if (rest.endsWith("$$")) {
    const inner = rest.slice(0, -2).trim();
    return inner.length > 0 && !inner.includes("$$");
  }
  return false;
}

function parseMathBlock(lines, start) {
  const open = lines[start].match(MATH_OPEN);
  if (!open) return null;
  const firstRest = open[1];
  const trimmedRest = firstRest.trim();

  if (trimmedRest.endsWith("$$") && trimmedRest.length > 2) {
    const inner = trimmedRest.slice(0, -2).trim();
    if (inner.length > 0 && !inner.includes("$$")) {
      return [{ type: "math", text: inner }, start + 1];
    }
    return null;
  }

  if (trimmedRest === "") {
    let end = start + 1;
    while (end < lines.length && !MATH_CLOSE.test(lines[end])) end++;
    if (end < lines.length) {
      return [{ type: "math", text: lines.slice(start + 1, end).join("\n") }, end + 1];
    }
    return null;
  }

  if (firstRest.includes("$$")) return null;
  let end = start + 1;
  while (end < lines.length) {
    const trimmedLine = lines[end].trimEnd();
    if (MATH_CLOSE.test(lines[end])) {
      const body = [firstRest, ...lines.slice(start + 1, end)].join("\n").trim();
      return [{ type: "math", text: body }, end + 1];
    }
    if (trimmedLine.endsWith("$$") && !trimmedLine.slice(0, -2).includes("$$")) {
      const body = [firstRest, ...lines.slice(start + 1, end), trimmedLine.slice(0, -2)].join("\n").trim();
      return [{ type: "math", text: body }, end + 1];
    }
    end++;
  }
  return null;
}

function startsBlock(line) {
  return (
    FENCE.test(line) ||
    startsMathBlock(line) ||
    HEADING.test(line) ||
    QUOTE.test(line) ||
    isRule(line) ||
    LIST_ITEM.test(line) ||
    startsDetails(line)
  );
}

// parseBlocks turns lines into a block tree:
// { type: "p" | "code" | "math" | "quote" | "list" | "heading" | "hr" | "table" | "details", ... }
// state is shared across the whole document: it numbers tables in reading
// order, for their accessible labels.
function parseBlocks(lines, depth, state) {
  const blocks = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") {
      i++;
      continue;
    }
    const fence = line.match(FENCE);
    if (fence && !(fence[1][0] === "`" && fence[2].includes("`"))) {
      const marker = fence[1];
      let end = i + 1;
      while (end < lines.length && !closesFence(lines[end], marker)) end++;
      if (end < lines.length) {
        blocks.push({ type: "code", text: lines.slice(i + 1, end).join("\n") });
        i = end + 1;
        continue;
      }
      // Unclosed fence: fall through and treat the line as text.
    }
    // <details> blocks (#474), nested no deeper than other containers; an
    // unmatched or too-deep opener stays literal text.
    const details = depth < MAX_DEPTH ? matchDetails(lines, i) : null;
    if (details) {
      blocks.push({
        type: "details",
        open: details.open,
        summary: details.summary,
        blocks: parseBlocks(details.body, depth + 1, state),
      });
      i = details.next;
      continue;
    }
    const mathBlock = parseMathBlock(lines, i);
    if (mathBlock) {
      blocks.push(mathBlock[0]);
      i = mathBlock[1];
      continue;
    }
    if (isRule(line)) {
      blocks.push({ type: "hr" });
      i++;
      continue;
    } else if (HEADING.test(line)) {
      const level = line.match(HEADING)[1].length;
      const content = stripClosingHashes(line.replace(HEADING, "").trim());
      blocks.push({ type: "heading", level, text: content });
      i++;
      continue;
    } else if (QUOTE.test(line)) {
      const inner = [];
      while (i < lines.length && QUOTE.test(lines[i])) inner.push(lines[i++].replace(QUOTE, ""));
      blocks.push(depth < MAX_DEPTH ? { type: "quote", blocks: parseBlocks(inner, depth + 1, state) } : { type: "p", text: inner.join("\n") });
      continue;
    } else if (LIST_ITEM.test(line)) {
      const [list, next] = parseList(lines, i, depth);
      blocks.push(list);
      i = next;
      continue;
    } else if (startsTable(lines, i)) {
      const [table, next] = parseTable(lines, i, startsBlock);
      table.number = ++state.tables;
      blocks.push(table);
      i = next;
      continue;
    }
    // Paragraph: until a blank line or the start of another block (a table
    // may interrupt it, as in GFM).
    const para = [line];
    i++;
    while (i < lines.length && lines[i].trim() !== "" && !startsBlock(lines[i]) && !startsTable(lines, i)) para.push(lines[i++]);
    blocks.push({ type: "p", text: para.join("\n") });
  }
  return blocks;
}

// stripClosingHashes removes an optional closing "###" sequence (preceded by
// whitespace) from a heading, without a backtracking regex.
function stripClosingHashes(s) {
  let end = s.length;
  while (end > 0 && s[end - 1] === "#") end--;
  if (end === s.length || (end > 0 && !/[ \t]/.test(s[end - 1]))) return s;
  return s.slice(0, end).trimEnd();
}

function closesFence(line, marker) {
  const s = line.trim();
  return s.length >= marker.length && s[0] === marker[0] && [...s].every((c) => c === marker[0]);
}

// parseList reads consecutive items of one list starting at lines[start].
// Items indented at least two spaces more than the first become a nested
// list under the previous item; indented plain lines continue an item.
function parseList(lines, start, depth) {
  const first = lines[start].match(LIST_ITEM);
  const indent = first[1].length;
  const ordered = /\d/.test(first[2]);
  const list = { type: "list", ordered, start: ordered ? parseInt(first[2], 10) : 1, items: [] };
  let i = start;
  while (i < lines.length) {
    const line = lines[i];
    if (line.trim() === "") break;
    const m = line.match(LIST_ITEM);
    if (m && m[1].length < indent + 2) {
      if (/\d/.test(m[2]) !== ordered || m[1].length < indent) break;
      list.items.push({ text: line.slice(m[0].length), children: null });
      i++;
      continue;
    }
    const item = list.items[list.items.length - 1];
    if (m && depth < MAX_DEPTH) {
      const [child, next] = parseList(lines, i, depth + 1);
      if (item.children) item.children.items.push(...child.items);
      else item.children = child;
      i = next;
      continue;
    }
    if (/^\s/.test(line) || !startsBlock(line)) {
      item.text += "\n" + line.trim();
      i++;
      continue;
    }
    break;
  }
  return [list, i];
}

function renderBlocks(blocks, mentions) {
  return blocks.map((b, i) => {
    switch (b.type) {
      case "code":
        if (!b.text.trim()) {
          return (
            <pre key={i} className="md-pre">
              <code>{b.text}</code>
            </pre>
          );
        }
        return (
          <div key={i} className="md-codeblock">
            <pre className="md-pre">
              <code>{b.text}</code>
            </pre>
            <CodeCopyButton text={b.text} />
          </div>
        );
      case "math":
        return (
          <div key={i} className="md-math-block" title={b.text}>
            <LatexMath tex={b.text} display />
          </div>
        );
      case "hr":
        return <hr key={i} className="md-hr" />;
      case "heading":
        return (
          <p key={i} className={`md-heading md-h${b.level}`}>
            {renderInline(b.text, 0, mentions)}
          </p>
        );
      case "quote":
        return (
          <blockquote key={i} className="md-quote">
            {renderBlocks(b.blocks, mentions)}
          </blockquote>
        );
      case "details":
        return (
          <details key={i} className="md-details" open={b.open || undefined}>
            <summary className="md-details-summary">
              <ChevronRight className="md-details-chevron" aria-hidden="true" />
              <span>{b.summary ? renderInline(b.summary, 0, mentions) : "Details"}</span>
            </summary>
            <div className="md-details-body">{renderBlocks(b.blocks, mentions)}</div>
          </details>
        );
      case "list":
        return renderList(b, i, mentions);
      case "table":
        return renderTable(b, i, mentions);
      default:
        return (
          <p key={i} className="md-p">
            {renderInline(b.text, 0, mentions)}
          </p>
        );
    }
  });
}

function renderList(list, key, mentions) {
  const items = list.items.map((item, i) => (
    <li key={i}>
      {renderInline(item.text, 0, mentions)}
      {item.children && renderList(item.children, "c", mentions)}
    </li>
  ));
  return list.ordered ? (
    <ol key={key} className="md-list" start={list.start !== 1 ? list.start : undefined}>
      {items}
    </ol>
  ) : (
    <ul key={key} className="md-list">
      {items}
    </ul>
  );
}

// renderTable wraps the table in a focusable, labelled region that scrolls
// horizontally when the table is wider than its column.
function renderTable(table, key, mentions) {
  const align = (c) => (table.aligns[c] ? { textAlign: table.aligns[c] } : undefined);
  const label = `Table ${table.number}`;
  const body = (
    <table className="md-table">
      <thead>
        <tr>
          {table.header.map((cell, c) => (
            <th key={c} scope="col" style={align(c)}>
              {renderInline(cell, 0, mentions)}
            </th>
          ))}
        </tr>
      </thead>
      {table.rows.length > 0 && (
        <tbody>
          {table.rows.map((row, r) => (
            <tr key={r}>
              {row.map((cell, c) => (
                <td key={c} style={align(c)}>
                  {renderInline(cell, 0, mentions)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      )}
    </table>
  );
  // The artifact viewer adds overflow cues and an expand view (#475).
  if (mentions.tableTools) {
    return (
      <TableFrame key={key} label={label}>
        {body}
      </TableFrame>
    );
  }
  return (
    <div key={key} className="md-table-wrap" role="region" aria-label={label} tabIndex={0}>
      {body}
    </div>
  );
}

// ---- Inline ----

const PUNCTUATION = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";
const WORD = /[\p{L}\p{N}_]/u;
const URL_START = /^(?:https?:\/\/|www\.)/i;
const URL_CHARS = /[^\s<>"'`]+/y;
// Punctuation that usually ends a sentence rather than the URL.
const TRAILING_PUNCTUATION = /[.,;:!?'")\]}*_~]+$/;

// trimUrl drops trailing punctuation, but keeps a closing ")" that balances
// an opening "(" inside the URL (e.g. Wikipedia links).
function trimUrl(url) {
  const trimmed = url.replace(TRAILING_PUNCTUATION, "");
  const tail = url.slice(trimmed.length);
  const opens = (trimmed.match(/\(/g) || []).length;
  const closes = (trimmed.match(/\)/g) || []).length;
  if (opens > closes && tail.startsWith(")")) return trimmed + ")";
  return trimmed;
}

const ARTIFACT_SPA_PATH = /^\/w\/([\w-]+)\/artifacts\/([^/\s<>"'`?#]+)$/;

// artifactSpaPath returns a same-origin /w/<ws>/artifacts/<file> SPA path for a
// relative artifact path or a full URL on the current origin (#918).
export function artifactSpaPath(url) {
  const u = url.trim();
  if (!u || /[\s\u0000-\u001f]/.test(u)) return null;
  if (ARTIFACT_SPA_PATH.test(u)) return u;
  if (/^https?:\/\//i.test(u) && typeof window !== "undefined") {
    try {
      const parsed = new URL(u);
      if (parsed.origin === window.location.origin && !parsed.search && !parsed.hash && ARTIFACT_SPA_PATH.test(parsed.pathname)) {
        return parsed.pathname;
      }
    } catch {}
  }
  return null;
}

// safeHref returns an allowed href for url, or null.
export function safeHref(url) {
  const u = url.trim();
  if (/[\s\u0000-\u001f]/.test(u)) return null;
  if (/^https?:\/\/[^/]/i.test(u) || /^mailto:[^@\s]+@[^@\s]+$/i.test(u)) return u;
  if (/^www\./i.test(u)) return `https://${u}`;
  return null;
}

function link(href, children, key, title) {
  const spa = artifactSpaPath(href);
  if (spa) {
    return (
      <a key={key} className="md-artifact" {...spaLink(spa)}>
        {children}
      </a>
    );
  }
  return (
    <a key={key} href={href} title={title} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}

// prLink is a pull request link (#472): opens in a new tab, styled like the
// other references.
function prLink(href, label, key, title = href) {
  return (
    <a key={key} className="md-pr" href={href} title={title} target="_blank" rel="noopener noreferrer">
      {label}
    </a>
  );
}

// makeFinder memoizes "first valid position of marker at or after from" per
// marker. Validity depends only on the candidate position, so a cached
// answer stays correct for any later from that does not pass it: every
// search is amortized linear over the text.
function makeFinder(s) {
  const cache = new Map();
  return (marker, from, valid) => {
    const c = cache.get(marker);
    if (c && from >= c.from && (c.at === -1 || c.at >= from)) return c.at;
    let j = s.indexOf(marker, from);
    while (j !== -1 && !valid(j)) j = s.indexOf(marker, j + 1);
    cache.set(marker, { from, at: j });
    return j;
  };
}

function count(s, ch, from, to) {
  let n = 0;
  for (let k = from; k < to; k++) if (s[k] === ch) n++;
  return n;
}

const isSpace = (c) => c === undefined || /\s/.test(c);
const isWord = (c) => c !== undefined && WORD.test(c);

function looksLikeCurrencyProse(expr) {
  return /^\d+(?:[.,]\d+)*\s/.test(expr) && !/[+\-*/=<>^_\\{}()[\]|]/.test(expr);
}

function findNextUnescapedDollar(s, from) {
  let k = from;
  while (k < s.length) {
    const ch = s[k];
    if (ch === "\n" || ch === "`") return -1;
    if (ch === "\\") {
      k += 2;
      continue;
    }
    if (ch === "$") return k;
    k++;
  }
  return -1;
}

function matchInlineMath(s, i, find) {
  if (s[i + 1] === "$") {
    if (s[i + 2] === "$") {
      let run = 3;
      while (s[i + run] === "$") run++;
      return { literal: "$".repeat(run), next: i + run };
    }
    if (s[i - 1] !== "$") {
      const end = find("$$", i + 2, (j) => s[j - 1] !== "\\" && s[j - 1] !== "$" && s[j + 2] !== "$");
      if (end !== -1) {
        const expr = s.slice(i + 2, end).trim();
        if (expr.length > 0 && !expr.includes("\n")) {
          return { expr, next: end + 2 };
        }
      }
    }
    return { literal: "$$", next: i + 2 };
  }

  const prev = s[i - 1];
  const afterOpen = s[i + 1];
  if (prev === "$" || prev === "\\" || (prev !== undefined && /\d/.test(prev)) || isSpace(afterOpen)) {
    return null;
  }
  const end = findNextUnescapedDollar(s, i + 1);
  if (end === -1 || s[end + 1] === "$") return null;
  if (isSpace(s[end - 1]) || /\d/.test(s[end + 1] ?? "")) return null;
  const expr = s.slice(i + 1, end);
  if (!expr || looksLikeCurrencyProse(expr)) return null;
  return { expr, next: end + 1 };
}

function renderInline(s, depth = 0, mentions = {}) {
  const nodes = [];
  let text = "";
  const flush = () => {
    if (text) nodes.push(text);
    text = "";
  };
  const push = (node) => {
    flush();
    nodes.push(node);
  };
  const find = makeFinder(s);
  const inner = (content) => (depth < MAX_DEPTH ? renderInline(content, depth + 1, mentions) : content);

  // Closers for paired markers: not preceded by whitespace, and for
  // underscores not followed by a word character (so snake_case stays).
  const closer = (marker) => (j) => {
    if (isSpace(s[j - 1]) || s[j - 1] === "\\") return false;
    const after = s[j + marker.length];
    if (marker.length === 1 && (after === marker || s[j - 1] === marker)) return false;
    return marker[0] !== "_" || !isWord(after);
  };

  let i = 0;
  while (i < s.length) {
    const c = s[i];

    if (c === "\\" && i + 1 < s.length && PUNCTUATION.includes(s[i + 1])) {
      text += s[i + 1];
      i += 2;
      continue;
    }
    if (c === "\n") {
      push(<br key={i} />);
      i++;
      continue;
    }
    if (c === "`") {
      let n = 1;
      while (s[i + n] === "`") n++;
      const run = "`".repeat(n);
      const end = find(run, i + n, (j) => s[j - 1] !== "`" && s[j + n] !== "`");
      if (end !== -1) {
        let code = s.slice(i + n, end).replace(/\n/g, " ");
        if (code.length > 2 && code.startsWith(" ") && code.endsWith(" ")) code = code.slice(1, -1);
        push(<code key={i} className="md-code">{code}</code>);
        i = end + n;
      } else {
        text += run;
        i += n;
      }
      continue;
    }
    if (c === "$") {
      const math = matchInlineMath(s, i, find);
      if (math?.expr !== undefined) {
        push(
          <span key={i} className="md-math" title={math.expr}>
            <LatexMath tex={math.expr} />
          </span>,
        );
        i = math.next;
        continue;
      }
      if (math?.literal) {
        text += math.literal;
        i = math.next;
        continue;
      }
      text += "$";
      i++;
      continue;
    }
    if ((c === "*" || c === "_" || c === "~") && !isSpace(s[i + 1])) {
      const double = s[i + 1] === c;
      const marker = double ? c + c : c;
      const opensWord = c !== "_" || !isWord(s[i - 1]);
      if ((c !== "~" || double) && opensWord && !isSpace(s[i + marker.length])) {
        const end = find(marker, i + marker.length + 1, closer(marker));
        if (end !== -1) {
          const content = inner(s.slice(i + marker.length, end));
          const Tag = c === "~" ? "del" : double ? "strong" : "em";
          push(<Tag key={i}>{content}</Tag>);
          i = end + marker.length;
          continue;
        }
      }
      text += marker;
      i += marker.length;
      continue;
    }
    if (c === "!" && s[i + 1] === "[") {
      // ![alt](path): a workspace image (#292). Anything else falls through,
      // so ![x](https://…) shows as "!" and a link, never a remote image.
      const close = find("]", i + 2, (j) => s[j - 1] !== "\\");
      if (close !== -1 && s[close + 1] === "(") {
        const end = s.indexOf(")", close + 2);
        const img = end !== -1 && end - close < 256 ? imagePath(s.slice(close + 2, end)) : null;
        if (img) {
          push(<MdImage key={i} path={img.path} ws={img.ws} alt={s.slice(i + 2, close)} />);
          i = end + 1;
          continue;
        }
      }
    }
    if (c === "[") {
      const close = find("]", i + 1, (j) => s[j - 1] !== "\\");
      if (close !== -1 && s[close + 1] === "(") {
        let end = find(")", close + 2, () => true);
        // Allow balanced parentheses in the URL (e.g. Wikipedia links).
        while (end !== -1 && count(s, "(", close + 2, end) > count(s, ")", close + 2, end)) {
          const next = s.indexOf(")", end + 1);
          if (next === -1 || next - close > 2048) break;
          end = next;
        }
        const rawTarget = end !== -1 ? s.slice(close + 2, end) : "";
        const href = rawTarget ? artifactSpaPath(rawTarget) || safeHref(rawTarget) : null;
        const label = s.slice(i + 1, close);
        if (href && label.trim()) {
          push(link(href, depth < MAX_DEPTH ? renderInline(label, MAX_DEPTH, mentions) : label, i));
          i = end + 1;
          continue;
        }
      }
      text += c;
      i++;
      continue;
    }
    if ((c === "h" || c === "H" || c === "w" || c === "W") && !isWord(s[i - 1]) && depth < MAX_DEPTH && URL_START.test(s.slice(i, i + 8))) {
      URL_CHARS.lastIndex = i;
      const url = trimUrl(URL_CHARS.exec(s)[0]);
      const href = safeHref(url);
      if (href) {
        // A pull request URL on a known host reads "owner/repo#N" (#472).
        const short = compactPRUrl(href, mentions.prContext);
        push(short ? prLink(href, short, i, url) : link(href, url, i));
        i += url.length;
        continue;
      }
    }
    if (
      c === "/" &&
      depth < MAX_DEPTH &&
      !isWord(s[i - 1]) &&
      s[i - 1] !== "/" &&
      s[i - 1] !== ":" &&
      s.slice(i, i + 3) === "/w/"
    ) {
      URL_CHARS.lastIndex = i;
      const candidate = trimUrl(URL_CHARS.exec(s)[0]);
      const spa = artifactSpaPath(candidate);
      if (spa) {
        push(
          <a key={i} className="md-artifact" {...spaLink(spa)}>
            {candidate}
          </a>,
        );
        i += candidate.length;
        continue;
      }
    }
    if (c === "#" && depth < MAX_DEPTH && isWord(s[i - 1])) {
      // owner/repo#N, with owner/repo still in the pending text (#472).
      const ref = matchRepoRef(s, i, text);
      const href = ref && repoRefHref(ref.owner, ref.name, ref.number, mentions.prContext);
      if (href) {
        text = text.slice(0, ref.start);
        push(prLink(href, `${ref.owner}/${ref.name}#${ref.number}`, i));
        i = ref.end;
        continue;
      }
    }
    if (c === "#" && depth < MAX_DEPTH && !isWord(s[i - 1]) && s[i - 1] !== "&" && s[i - 1] !== "/") {
      const m = s.slice(i + 1, i + 11).match(/^\d{1,9}(?![\p{L}\p{N}_])/u);
      if (m && refersToPR(s.slice(Math.max(0, i - 16), i))) {
        // "PR #N" links when one repository makes the target unambiguous.
        const href = singleRepoPRHref(m[0], mentions.prContext);
        if (href) {
          push(prLink(href, `#${m[0]}`, i));
          i += 1 + m[0].length;
          continue;
        }
      } else if (m) {
        const num = Number(m[0]);
        const it = mentions.itemsByNumber?.get(num);
        const itemTitle = it
          ? `#${m[0]}: ${it.title} (${(it.status || "open").replace(/_/g, " ")})`
          : `Open backlog item #${m[0]}`;
        const self = num === mentions.currentItemNumber;
        push(
          <a key={i} className={self ? "md-item md-item-self" : "md-item"} title={itemTitle} {...itemLink(num)}>
            #{m[0]}
            {self && <span className="md-item-self-label"> (this item)</span>}
          </a>,
        );
        i += 1 + m[0].length;
        continue;
      }
    }
    if (c === "@" && !isWord(s[i - 1]) && /[\p{L}\p{N}_]/u.test(s[i + 1] ?? "")) {
      const matched = matchMention(s, i, mentions.participants);
      if (matched) {
        if (matched.kind === "broadcast") {
          const onClick = mentions.onMentionClick;
          const label = `@${matched.name}`;
          push(
            onClick ? (
              <button
                key={i}
                type="button"
                className="md-mention md-mention-chip md-mention-all"
                title="Notify everyone in the workspace"
                onClick={() => onClick(matched.name)}
              >
                {label}
              </button>
            ) : (
              <span key={i} className="md-mention md-mention-chip md-mention-all" title="Notify everyone in the workspace">
                {label}
              </span>
            ),
          );
          i += 1 + matched.length;
          continue;
        }
        const p = matched.participant;
        const isMe = Boolean(mentions.me && p.id === mentions.me.id);
        const cls = isMe ? "md-mention md-mention-chip md-mention-me" : "md-mention md-mention-chip";
        const tip = participantTooltip(p);
        const onClick = mentions.onMentionClick;
        const innerChip = (
          <>
            {p.emoji && (
              <span className="md-mention-emoji" aria-hidden="true">
                {p.emoji}
              </span>
            )}
            @{p.name}
          </>
        );
        push(
          onClick ? (
            <button key={i} type="button" className={cls} title={tip} onClick={() => onClick(p.name)}>
              {innerChip}
            </button>
          ) : (
            <span key={i} className={cls} title={tip}>
              {innerChip}
            </span>
          ),
        );
        i += 1 + matched.length;
        continue;
      }
      const m = s.slice(i + 1, i + 65).match(/^[\p{L}\p{N}_.-]*[\p{L}\p{N}_]/u);
      text += `@${m[0]}`;
      i += 1 + m[0].length;
      continue;
    }
    text += c;
    i++;
  }
  flush();
  return nodes.map((n, k) => (typeof n === "string" ? <Fragment key={`t${k}`}>{n}</Fragment> : n));
}
