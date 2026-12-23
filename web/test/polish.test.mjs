import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");
const srcRoot = path.resolve(webRoot, "src");

let vite;
let GraphicalProvider;
let graphicalTheme;
let LatexMath;
let Markdown;
let MarkdownModule;
let MessageFoldModule;
let CopyLinkModule;
let NavModule;
let WorkspaceModule;
let BacklogDialogModule;
let IdeasModule;
let ChatModule;
let RecurringModule;
let FeedbackModule;
let TodosModule;
let MentionModule;
let AppThemeModule;
let KanbanModule;
let MessageDetailsModule;
let ArtifactsModule;
let CopyMarkdownModule;

function collectSourceFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectSourceFiles(full));
    else if (/\.(?:js|jsx|ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function renderWithTheme(element) {
  return renderToStaticMarkup(
    React.createElement(GraphicalProvider, { document: graphicalTheme, colorMode: "light" }, element),
  );
}

before(async () => {
  vite = await createServer({
    root: webRoot,
    logLevel: "error",
    server: { middlewareMode: true },
    appType: "custom",
  });
  const graphical = await vite.ssrLoadModule("components/graphical");
  GraphicalProvider = graphical.GraphicalProvider;
  graphicalTheme = graphical.theme;
  LatexMath = (await vite.ssrLoadModule("/src/math.jsx")).default;
  MarkdownModule = await vite.ssrLoadModule("/src/Markdown.jsx");
  Markdown = MarkdownModule.default;
  MessageFoldModule = await vite.ssrLoadModule("/src/MessageFold.jsx");
  CopyLinkModule = await vite.ssrLoadModule("/src/ui/CopyLinkButton.jsx");
  NavModule = await vite.ssrLoadModule("/src/nav.js");
  WorkspaceModule = await vite.ssrLoadModule("/src/Workspace.jsx");
  BacklogDialogModule = await vite.ssrLoadModule("/src/BacklogItemDialog.jsx");
  IdeasModule = await vite.ssrLoadModule("/src/Ideas.jsx");
  ChatModule = await vite.ssrLoadModule("/src/Chat.jsx");
  RecurringModule = await vite.ssrLoadModule("/src/Recurring.jsx");
  FeedbackModule = await vite.ssrLoadModule("/src/Feedback.jsx");
  TodosModule = await vite.ssrLoadModule("/src/Todos.jsx");
  MentionModule = await vite.ssrLoadModule("/src/mentions.jsx");
  AppThemeModule = await vite.ssrLoadModule("/src/ui/AppTheme.jsx");
  KanbanModule = await vite.ssrLoadModule("/src/Kanban.jsx");
  MessageDetailsModule = await vite.ssrLoadModule("/src/MessageDetails.jsx");
  ArtifactsModule = await vite.ssrLoadModule("/src/Artifacts.jsx");
  CopyMarkdownModule = await vite.ssrLoadModule("/src/ui/CopyMarkdownButton.jsx");
});

after(async () => {
  await vite?.close();
});

test("zero dangerouslySetInnerHTML across web/src", () => {
  const files = collectSourceFiles(srcRoot);
  assert.ok(files.length > 0);
  for (const file of files) {
    const src = fs.readFileSync(file, "utf8");
    const stripped = src.replace(/\/\/.*$/gm, "").replace(/\/\*[\s\S]*?\*\//g, "");
    assert.equal(
      stripped.includes("dangerouslySetInnerHTML"),
      false,
      `Forbidden dangerouslySetInnerHTML found in ${path.relative(webRoot, file)}`,
    );
  }
});

test("zero React hooks placed after conditional return statements across web/src", async () => {
  const esbuild = await import("esbuild");
  const files = collectSourceFiles(srcRoot);
  const hookCallPattern = /\buse[A-Z][A-Za-z0-9_]*\s*\(/g;

  // Positive control: verify the detector catches both single-line and block early returns.
  assert.deepEqual(
    findHookAfterReturnViolations("function Bad(p) { if (!p) return null; const [x] = useState(0); return x; }", hookCallPattern),
    ["useState"],
  );
  assert.deepEqual(
    findHookAfterReturnViolations("function Bad2(p) { if (!p) { return null; } useEffect(() => {}, []); return null; }", hookCallPattern),
    ["useEffect"],
  );

  for (const file of files) {
    const raw = fs.readFileSync(file, "utf8");
    const { code } = await esbuild.transform(raw, {
      loader: file.endsWith("tsx") ? "tsx" : file.endsWith("ts") ? "ts" : "jsx",
      jsx: "transform",
    });
    const violations = findHookAfterReturnViolations(code, hookCallPattern);
    assert.deepEqual(
      violations,
      [],
      `Hook called after conditional return in ${path.relative(webRoot, file)}: ${violations.join(", ")}`,
    );
  }
});

function findHookAfterReturnViolations(code, hookRegex) {
  const cleaned = stripStringsAndComments(code);
  const violations = [];
  const fnHeader = /\bfunction\s+([A-Za-z0-9_$]+)?\s*\([^)]*\)\s*\{|\([^)]*\)\s*=>\s*\{/g;
  let match;
  while ((match = fnHeader.exec(cleaned)) !== null) {
    const openBrace = cleaned.indexOf("{", match.index);
    if (openBrace === -1) continue;
    let depth = 1;
    let pos = openBrace + 1;
    let sawConditionalReturn = false;
    while (pos < cleaned.length && depth > 0) {
      const ch = cleaned[pos];
      if (ch === "{") {
        depth++;
        pos++;
        continue;
      }
      if (ch === "}") {
        depth--;
        pos++;
        continue;
      }
      if (depth === 2 && /\breturn\b/.test(cleaned.slice(pos, pos + 7)) && (pos === 0 || !/[A-Za-z0-9_$]/.test(cleaned[pos - 1]))) {
        const beforeBrace = cleaned.slice(openBrace + 1, pos);
        const lastOpen = beforeBrace.lastIndexOf("{");
        const headerBefore = beforeBrace.slice(Math.max(0, lastOpen - 80), lastOpen);
        if (/\b(?:if|switch|for|while)\s*\([^)]*\)\s*$/.test(headerBefore) || /\belse\s*$/.test(headerBefore)) {
          sawConditionalReturn = true;
        }
      } else if (depth === 1 && /\bif\s*\(/.test(cleaned.slice(pos, pos + 10)) && (pos === 0 || !/[A-Za-z0-9_$]/.test(cleaned[pos - 1]))) {
        const singleLineIfReturn = cleaned.slice(pos).match(/^if\s*\([^;{]*\)\s*return\b/);
        if (singleLineIfReturn) {
          sawConditionalReturn = true;
          pos += singleLineIfReturn[0].length;
          continue;
        }
      } else if (depth === 1 && sawConditionalReturn) {
        hookRegex.lastIndex = pos;
        const hm = hookRegex.exec(cleaned);
        if (hm && hm.index === pos && (pos === 0 || !/[A-Za-z0-9_$.]/.test(cleaned[pos - 1]))) {
          violations.push(hm[0].replace(/\s*\($/, ""));
        }
      }
      pos++;
    }
  }
  return violations;
}

function stripStringsAndComments(src) {
  let out = "";
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === "/" && src[i + 1] === "/") {
      while (i < src.length && src[i] !== "\n") {
        out += " ";
        i++;
      }
      continue;
    }
    if (c === "/" && src[i + 1] === "*") {
      out += "  ";
      i += 2;
      while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) {
        out += src[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < src.length) {
        out += "  ";
        i += 2;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      out += quote;
      i++;
      while (i < src.length && src[i] !== quote) {
        if (src[i] === "\\") {
          out += "  ";
          i += 2;
          continue;
        }
        out += src[i] === "\n" ? "\n" : " ";
        i++;
      }
      if (i < src.length) {
        out += quote;
        i++;
      }
      continue;
    }
    out += c;
    i++;
  }
  return out;
}

test("LatexMath renders fractions, roots, Greek, scripts, limits, blackboard bold, and matrices", () => {
  const fracHtml = renderToStaticMarkup(React.createElement(LatexMath, { tex: "\\frac{a + 1}{b - 1}" }));
  assert.match(fracHtml, /<math><mfrac><mrow><mi>a<\/mi><mo>\+<\/mo><mn>1<\/mn><\/mrow><mrow><mi>b<\/mi><mo>−<\/mo><mn>1<\/mn><\/mrow><\/mfrac><\/math>/);

  const rootHtml = renderToStaticMarkup(React.createElement(LatexMath, { tex: "\\sqrt{x^2 + 1} + \\sqrt[3]{8}" }));
  assert.ok(rootHtml.includes("<msqrt>"));
  assert.ok(rootHtml.includes("<mroot>"));
  assert.ok(rootHtml.includes("<mn>3</mn>"));

  const greekHtml = renderToStaticMarkup(
    React.createElement(LatexMath, { tex: "\\alpha + \\varepsilon + \\varphi + \\Gamma + \\Omega" }),
  );
  for (const sym of ["α", "ε", "φ", "Γ", "Ω"]) {
    assert.ok(greekHtml.includes(sym), `Missing Greek symbol ${sym} in ${greekHtml}`);
  }

  const inlineSum = renderToStaticMarkup(React.createElement(LatexMath, { tex: "\\sum_{i=1}^{n} x_i^2" }));
  assert.ok(inlineSum.includes("<msubsup>"), `Inline sum should use msubsup: ${inlineSum}`);

  const displaySum = renderToStaticMarkup(
    React.createElement(LatexMath, { tex: "\\sum_{i=1}^{n} x_i^2 = \\int_0^1 f'(t) \\, \\mathrm{d}t", display: true }),
  );
  assert.ok(displaySum.includes('<math display="block">'));
  assert.ok(displaySum.includes("<munderover>"), `Display sum should use munderover: ${displaySum}`);
  assert.ok(displaySum.includes("<msubsup>"), `Integral should use msubsup: ${displaySum}`);
  assert.ok(displaySum.includes("′"), `Prime should render ′: ${displaySum}`);

  const setsHtml = renderToStaticMarkup(
    React.createElement(LatexMath, { tex: "x \\in \\mathbb{R}^n, \\mathbb{N}, \\mathbb{Z}, \\mathbb{Q}, \\mathbb{C}, \\mathbb{E}, \\mathbb{P}" }),
  );
  for (const bb of ["ℝ", "ℕ", "ℤ", "ℚ", "ℂ", "𝔼", "ℙ", "∈"]) {
    assert.ok(setsHtml.includes(bb), `Missing ${bb} in ${setsHtml}`);
  }

  const matrixHtml = renderToStaticMarkup(
    React.createElement(LatexMath, {
      tex: "\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}",
      display: true,
    }),
  );
  assert.ok(matrixHtml.includes("<mtable>"));
  assert.ok(matrixHtml.includes("<mtr><mtd><mi>a</mi></mtd><mtd><mi>b</mi></mtd></mtr>"));
  assert.ok(matrixHtml.includes('<mo stretchy="true">(</mo>'));
  assert.ok(matrixHtml.includes('<mo stretchy="true">)</mo>'));

  const subSupOrderA = renderToStaticMarkup(React.createElement(LatexMath, { tex: "x_i^2" }));
  const subSupOrderB = renderToStaticMarkup(React.createElement(LatexMath, { tex: "x^2_i" }));
  assert.equal(subSupOrderA, subSupOrderB, "x_i^2 and x^2_i must produce identical msubsup order");
  assert.match(subSupOrderA, /<msubsup><mi>x<\/mi><mi>i<\/mi><mn>2<\/mn><\/msubsup>/);

  const accentsAndDelims = renderToStaticMarkup(
    React.createElement(LatexMath, {
      tex: "\\hat{x} + \\bar{y} + \\vec{v} + \\tilde{z} + \\dot{q} + \\ddot{q} + \\overline{AB} + \\widehat{xyz} + \\left\\langle u, \\|v\\| \\right\\rangle + \\left. f \\right|_0^1",
    }),
  );
  assert.ok(accentsAndDelims.includes("<mover"));
  assert.ok(accentsAndDelims.includes("⟨"));
  assert.ok(accentsAndDelims.includes("⟩"));
  assert.ok(accentsAndDelims.includes("‖"));

  const casesAndFonts = renderToStaticMarkup(
    React.createElement(LatexMath, {
      tex: "\\mathcal{L}(x) = \\begin{cases} \\mathbf{x} & \\text{if } x \\ge 0 \\\\ \\sin(x) + \\ln(1 + \\exp(x)) & \\text{otherwise} \\end{cases}",
      display: true,
    }),
  );
  assert.ok(casesAndFonts.includes("ℒ"));
  assert.ok(casesAndFonts.includes('class="math-cases"'));
  assert.ok(casesAndFonts.includes("<mtext>if </mtext>"));
  assert.ok(casesAndFonts.includes("≥"));
  assert.ok(casesAndFonts.includes('<mi mathvariant="normal">sin</mi>'));

  const bigOpsDisplay = renderToStaticMarkup(
    React.createElement(LatexMath, {
      tex: "\\prod_{k=1}^n a_k + \\bigcup_{i=1}^n A_i + \\bigcap_{i=1}^n B_i + \\lim_{x \\to \\infty} f(x)",
      display: true,
    }),
  );
  assert.equal((bigOpsDisplay.match(/<munderover>/g) || []).length, 3);
  assert.ok(bigOpsDisplay.includes("<munder>"));
});

test("Markdown renders inline $...$, display $$...$$, currency guards, and malformed LaTeX safely", () => {
  const inlineHtml = renderToStaticMarkup(
    React.createElement(Markdown, { text: "Let $x = 5$ and $y = 10$ so $x + y = 15$." }),
  );
  assert.equal((inlineHtml.match(/class="md-math"/g) || []).length, 3);
  assert.ok(inlineHtml.includes("<math>"));

  const currencyRange = renderToStaticMarkup(
    React.createElement(Markdown, { text: "Plan costs $5 to $10 per seat, or $100 flat." }),
  );
  assert.equal(currencyRange.includes("<math"), false, `Currency should not render as math: ${currencyRange}`);
  assert.ok(currencyRange.includes("Plan costs $5 to $10 per seat, or $100 flat."));

  const mixedCurrencyAndMath = renderToStaticMarkup(
    React.createElement(Markdown, { text: "It costs $100 and $x = 5$." }),
  );
  assert.equal((mixedCurrencyAndMath.match(/class="md-math"/g) || []).length, 1);
  assert.ok(mixedCurrencyAndMath.includes("It costs $100 and "));

  const escapedDollar = renderToStaticMarkup(
    React.createElement(Markdown, { text: "Escaped \\$100 and \\$200 stay text." }),
  );
  assert.equal(escapedDollar.includes("<math"), false);
  assert.ok(escapedDollar.includes("Escaped $100 and $200 stay text."));

  const proseDigits = renderToStaticMarkup(
    React.createElement(Markdown, { text: "Pay $50 total$ at checkout." }),
  );
  assert.equal(proseDigits.includes("<math"), false);

  const blockMath = renderToStaticMarkup(
    React.createElement(Markdown, {
      text: "Before:\n\n$$\n\\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}\n$$\n\nAfter.",
    }),
  );
  assert.ok(blockMath.includes('class="md-math-block"'));
  assert.ok(blockMath.includes('<math display="block">'));
  assert.ok(blockMath.includes("±"));

  const singleLineBlock = renderToStaticMarkup(
    React.createElement(Markdown, { text: "$$E = mc^2$$" }),
  );
  assert.ok(singleLineBlock.includes('class="md-math-block"'));

  const dualInlineDouble = renderToStaticMarkup(
    React.createElement(Markdown, { text: "Compare $$a^2$$ and $$b^2$$ inline." }),
  );
  assert.equal(dualInlineDouble.includes('class="md-math-block"'), false);
  assert.equal((dualInlineDouble.match(/class="md-math"/g) || []).length, 2);

  const nthTerm = renderToStaticMarkup(
    React.createElement(Markdown, { text: "Compute the $n$th term after `echo $1` for $1,000.50 to $2,500.00." }),
  );
  assert.equal((nthTerm.match(/class="md-math"/g) || []).length, 1);
  assert.ok(nthTerm.includes('<code class="md-code">echo $1</code>'));
  assert.ok(nthTerm.includes("$1,000.50 to $2,500.00"));

  for (const broken of ["$x^$", "$\\frac{1}$", "$\\sqrt[3$", "$\\left( x$", "$\\begin{pmatrix} 1 & 2$", "$\\unknown{z}$"]) {
    const safeHtml = renderToStaticMarkup(React.createElement(Markdown, { text: broken }));
    assert.ok(safeHtml.includes("<math>"), `Malformed math ${broken} should degrade cleanly: ${safeHtml}`);
  }
});

test("the sidebar counts unopened artifacts, kept live by artifact events on any screen (#462)", () => {
  const { ScreenCount, collectionFor } = WorkspaceModule;
  const three = renderToStaticMarkup(React.createElement(ScreenCount, { screen: "artifacts", counts: { artifacts: 3 } }));
  assert.match(three, /class="nav-count nav-count-strong"/);
  assert.match(three, /aria-label="3 new or updated artifacts"/);
  assert.match(three, />3<\/span>/);
  const one = renderToStaticMarkup(React.createElement(ScreenCount, { screen: "artifacts", counts: { artifacts: 1 } }));
  assert.match(one, /aria-label="1 new or updated artifact"/);
  assert.equal(renderToStaticMarkup(React.createElement(ScreenCount, { screen: "artifacts", counts: { artifacts: 0 } })), "");
  for (const type of ["artifact.added", "artifact.updated", "artifact.deleted"]) {
    assert.deepEqual(collectionFor({ type, data: {} }), ["artifacts"], type);
  }
});

test("Markdown fenced code blocks get a copy button; empty blocks and inline code do not (#463)", () => {
  const html = renderWithTheme(
    React.createElement(Markdown, { text: "Run `make web` then:\n```\ngo test ./...\n```" }),
  );
  assert.equal((html.match(/class="md-codeblock"/g) || []).length, 1);
  assert.match(html, /<div class="md-codeblock"><pre class="md-pre"><code>go test \.\/\.\.\.<\/code><\/pre><button/);
  assert.match(html, /aria-label="Copy code"/);
  assert.match(html, /role="status" aria-live="polite"/);
  // The button is a sibling of the <pre>, so the code's text stays exactly the code.
  const pre = html.match(/<pre class="md-pre">([\s\S]*?)<\/pre>/)[1];
  assert.equal(pre, "<code>go test ./...</code>");
  // Inline code stays a plain span.
  assert.match(html, /<code class="md-code">make web<\/code>/);
  assert.equal((html.match(/Copy code/g) || []).length, 2, "one button: aria-label and title");

  const empty = renderWithTheme(React.createElement(Markdown, { text: "```\n   \n```" }));
  assert.ok(empty.includes('class="md-pre"'));
  assert.ok(!empty.includes("md-codeblock"));
  assert.ok(!empty.includes("Copy code"));

  const two = renderWithTheme(React.createElement(Markdown, { text: "```\na\n```\n\n```\nb\n```" }));
  assert.equal((two.match(/aria-label="Copy code"/g) || []).length, 2);
});

test("Kanban folds paused items into a collapsible Paused section atop Backlog, keeping 3 columns (#468)", () => {
  const { default: Kanban } = KanbanModule;
  const card = (id, status, position) => ({ id, number: id, title: `Item ${id}`, status, position, prs: [], needs: [], created_by: 1, created_at: 1, updated_at: 1 });
  const reorder = { arrange: (_g, l) => l, classesFor: () => [], isLifted: () => false, pointerDown() {}, keyDown() {} };
  const board = (groups, extra = {}) =>
    renderWithTheme(
      React.createElement(Kanban, {
        groups,
        done: [],
        pending: [],
        participants: [],
        me: null,
        repos: [],
        run() {},
        reorder,
        onOpen() {},
        onAdd() {},
        ...extra,
      }),
    );
  const withPaused = { in_progress: [card(5, "in_progress", 1)], open: [card(1, "open", 2), card(3, "open", 4)], paused: [card(2, "paused", 3)] };

  const collapsed = board(withPaused);
  assert.equal((collapsed.match(/class="kanban-col"/g) || []).length, 3, "still three columns");
  assert.match(collapsed, /class="kanban-paused has-next"/);
  assert.match(collapsed, /<button type="button" class="kanban-paused-head" aria-expanded="false">[\s\S]*?<span>Paused<\/span><span class="count">1<\/span>/);
  assert.ok(!collapsed.includes("Item 2"), "paused cards are hidden while collapsed");
  assert.ok(collapsed.includes("Item 1") && collapsed.includes("Item 3"));
  // The Paused section comes first in the Backlog column, before the open cards.
  assert.ok(collapsed.indexOf("kanban-paused-head") < collapsed.indexOf("Item 1"));

  const searching = board(withPaused, { isFiltering: true });
  assert.match(searching, /class="kanban-paused-head" aria-expanded="true"/);
  assert.match(searching, /data-id="2" data-status="paused" data-group="paused"/, "paused cards reorder among themselves");
  assert.match(searching, /data-id="1" data-status="open" data-group="open"/);

  const none = board({ in_progress: [], open: [card(1, "open", 1)], paused: [] });
  assert.ok(!none.includes("kanban-paused"), "no Paused chrome without paused items");

  const onlyPaused = board({ in_progress: [], open: [], paused: [card(2, "paused", 1)] });
  assert.match(onlyPaused, /class="kanban-paused"/, "no divider when nothing follows");
  assert.ok(!onlyPaused.includes("Nothing queued."));
});

test("MessageFold registers a single shared selectionchange listener and expands matching fold", () => {
  const {
    default: MessageFold,
    registerActiveFold,
    handleFoldSelectionChange,
    activeFoldCount,
    isSelectionListenerAttached,
  } = MessageFoldModule;

  let added = 0;
  let removed = 0;
  const handlers = new Set();
  const mockDoc = {
    addEventListener(type, fn) {
      if (type === "selectionchange") {
        added++;
        handlers.add(fn);
      }
    },
    removeEventListener(type, fn) {
      if (type === "selectionchange") {
        removed++;
        handlers.delete(fn);
      }
    },
  };

  assert.equal(activeFoldCount(), 0);
  assert.equal(isSelectionListenerAttached(), false);
  assert.equal(handlers.size, 0);

  const nodeA = { name: "a" };
  const nodeB = { name: "b" };
  const nodeC = { name: "c" };
  let expandedA = false;
  let expandedB = false;
  let expandedC = false;

  const unregA = registerActiveFold(
    { getElement: () => ({ contains: (n) => n === nodeA }), expand: () => (expandedA = true) },
    mockDoc,
  );
  assert.equal(activeFoldCount(), 1);
  assert.equal(isSelectionListenerAttached(), true);
  assert.equal(added, 1);
  assert.equal(handlers.size, 1);

  const unregB = registerActiveFold(
    { getElement: () => ({ contains: (n) => n === nodeB }), expand: () => (expandedB = true) },
    mockDoc,
  );
  const unregC = registerActiveFold(
    { getElement: () => ({ contains: (n) => n === nodeC }), expand: () => (expandedC = true) },
    mockDoc,
  );
  assert.equal(activeFoldCount(), 3);
  assert.equal(added, 1, "Must attach only ONE shared selectionchange listener for multiple folds");
  assert.equal(handlers.size, 1);

  handleFoldSelectionChange(mockDoc, {
    getSelection: () => ({ isCollapsed: true, anchorNode: nodeB, focusNode: nodeB }),
  });
  assert.equal(expandedB, false, "Collapsed selection must not expand folded message");

  handleFoldSelectionChange(mockDoc, {
    getSelection: () => ({ isCollapsed: false, anchorNode: null, focusNode: nodeB }),
  });
  assert.equal(expandedA, false);
  assert.equal(expandedB, true, "Non-collapsed selection inside fold B must auto-expand fold B");
  assert.equal(expandedC, false);

  unregA();
  unregB();
  assert.equal(activeFoldCount(), 1);
  assert.equal(removed, 0, "Listener stays active while 1 collapsed fold remains");

  unregC();
  assert.equal(activeFoldCount(), 0);
  assert.equal(isSelectionListenerAttached(), false);
  assert.equal(removed, 1, "Listener must be removed once activeFolds drops to 0");
  assert.equal(handlers.size, 0);

  const shortHtml = renderToStaticMarkup(
    React.createElement(MessageFold, { text: "Short note" }, React.createElement("p", null, "Short note")),
  );
  assert.equal(shortHtml, "<p>Short note</p>");

  const longBody = Array.from({ length: 20 }, (_, i) => `Line ${i + 1}`).join("\n");
  const longHtml = renderToStaticMarkup(
    React.createElement(MessageFold, { text: longBody }, React.createElement("p", null, longBody)),
  );
  assert.ok(longHtml.includes('class="msg-fold"'));
});

test("CopyLinkButton, SidebarResizer clamping, Chat, and ItemDialog render cleanly", async () => {
  const { default: CopyLinkButton, resolveAbsoluteUrl, copyTextToClipboard } = CopyLinkModule;
  const {
    SIDEBAR_MIN,
    SIDEBAR_MAX,
    DEFAULT_SIDEBAR_WIDTH,
    clampSidebarWidth,
    parseStoredSidebarWidth,
    SidebarResizer,
  } = WorkspaceModule;
  const { ItemDialog } = BacklogDialogModule;
  const { default: Chat } = ChatModule;
  const { MentionProvider } = MentionModule;

  assert.equal(
    resolveAbsoluteUrl("/w/demo/chat#msg-42", "https://unison.example"),
    "https://unison.example/w/demo/chat#msg-42",
  );
  assert.equal(
    resolveAbsoluteUrl("/w/demo?item=280", "https://unison.example"),
    "https://unison.example/w/demo?item=280",
  );

  let copiedValue = null;
  const prevNav = globalThis.navigator;
  Object.defineProperty(globalThis, "navigator", {
    configurable: true,
    value: {
      clipboard: {
        writeText: async (v) => {
          copiedValue = v;
        },
      },
    },
  });
  try {
    const ok = await copyTextToClipboard("https://unison.example/w/demo?item=280");
    assert.equal(ok, true);
    assert.equal(copiedValue, "https://unison.example/w/demo?item=280");
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: prevNav });
  }

  assert.equal(clampSidebarWidth(120), SIDEBAR_MIN);
  assert.equal(clampSidebarWidth(600), SIDEBAR_MAX);
  assert.equal(clampSidebarWidth(400, 660), 300, "Must leave at least MAIN_MIN=360px for .shell-main");
  assert.equal(parseStoredSidebarWidth(null), null);
  assert.equal(parseStoredSidebarWidth("invalid"), null);
  assert.equal(parseStoredSidebarWidth("280"), 280);
  assert.equal(parseStoredSidebarWidth("999"), SIDEBAR_MAX);

  const resizerHtml = renderToStaticMarkup(
    React.createElement(SidebarResizer, { shellRef: { current: null }, width: null, onWidth: () => {} }),
  );
  assert.ok(resizerHtml.includes('role="separator"'));
  assert.ok(resizerHtml.includes('aria-label="Resize sidebar"'));
  assert.ok(resizerHtml.includes(`aria-valuemin="${SIDEBAR_MIN}"`));
  assert.ok(resizerHtml.includes(`aria-valuemax="${SIDEBAR_MAX}"`));
  assert.ok(resizerHtml.includes(`aria-valuenow="${DEFAULT_SIDEBAR_WIDTH}"`));

  const copyBtnHtml = renderWithTheme(
    React.createElement(CopyLinkButton, {
      href: "/w/demo?item=280",
      label: "Copy link to #280",
      title: "Copy link to item",
    }),
  );
  assert.ok(copyBtnHtml.includes('aria-label="Copy link to #280"'));
  assert.ok(copyBtnHtml.includes('title="Copy link to item"'));

  const item = {
    id: 280,
    number: 280,
    workspace_id: "demo",
    title: "UI & rendering polish",
    body: "Supports inline math $E = mc^2$ cleanly.",
    status: "in_progress",
    created_at: Date.now() - 60000,
    created_by: 1,
    prs: [],
    needs: [],
    message_count: 0,
    comment_count: 0,
  };
  const participants = [{ id: 1, name: "Alex", emoji: "🦊" }];
  const dialogHtml = renderWithTheme(
    React.createElement(
      MentionProvider,
      { participants, items: [item], me: participants[0] },
      React.createElement(ItemDialog, {
        item,
        items: [item],
        workspace: { id: "demo", name: "Demo" },
        participants,
        me: participants[0],
        call: () => Promise.resolve([]),
        run: () => Promise.resolve(null),
        onClose: () => {},
      }),
    ),
  );
  assert.ok(dialogHtml.includes("item-dialog"));
  assert.ok(dialogHtml.includes('aria-label="Copy link to #280"'));
  assert.ok(dialogHtml.includes("<math>"));

  const chatHtml = renderWithTheme(
    React.createElement(
      MentionProvider,
      { participants, items: [item], me: participants[0] },
      React.createElement(Chat, {
        workspaceId: "demo",
        messages: [
          {
            id: 99,
            author_id: 1,
            body: "Check $\\alpha + \\beta$!",
            created_at: Date.now(),
            reactions: [],
          },
        ],
        activity: [],
        updateMessages: () => {},
        newAfter: 0,
        mention: null,
        onMentioned: () => {},
        items: [item],
        participants,
        me: participants[0],
        call: () => Promise.resolve([]),
        onError: () => {},
        shown: null,
      }),
    ),
  );
  assert.ok(chatHtml.includes('aria-label="Copy link to message"'));
  assert.ok(chatHtml.includes("α"));
  // #485: a Copy Markdown button sits between Reply and Copy link.
  const reply = chatHtml.indexOf('title="Reply in thread"');
  const copyMd = chatHtml.indexOf('aria-label="Copy message as Markdown"');
  const copyLink = chatHtml.indexOf('aria-label="Copy link to message"');
  assert.ok(reply >= 0 && reply < copyMd && copyMd < copyLink, "Reply, Copy Markdown, Copy link in order");
  assert.ok(chatHtml.includes('title="Copy Markdown"'));

  const ideasHtml = renderWithTheme(
    React.createElement(
      MentionProvider,
      { participants, items: [item], me: participants[0] },
      React.createElement(IdeasModule.default, {
        ideas: [{ id: 7, workspace_id: "demo", title: "Math rendering", body: "Try $\\pi$", status: "open", created_at: Date.now(), created_by: 1, comment_count: 0 }],
        setIdeas: () => {},
        participants,
        me: participants[0],
        call: () => Promise.resolve([]),
        onError: () => {},
      }),
    ),
  );
  assert.ok(ideasHtml.includes("Math rendering"));
});

test("deep links for threads, schedules, feedback, todos, and custom sections", async () => {
  const {
    itemHref,
    messageHref,
    threadHref,
    ideaHref,
    scheduleHref,
    feedbackHref,
    todoHref,
    readIntParam,
    withSearchParam,
  } = NavModule;
  const { default: Chat } = ChatModule;
  const { default: Recurring } = RecurringModule;
  const { default: Feedback } = FeedbackModule;
  const { default: Todos } = TodosModule;
  const { MentionProvider } = MentionModule;

  assert.equal(itemHref(42, "ws_1"), "/w/ws_1?item=42");
  assert.equal(itemHref(42, "ws_1", "decisions"), "/w/ws_1/s/decisions?item=42");
  assert.equal(messageHref(4450, "ws_1"), "/w/ws_1/chat#msg-4450");
  assert.equal(messageHref(4462, "ws_1", 4450), "/w/ws_1/chat?thread=4450#msg-4462");
  assert.equal(threadHref(4450, "ws_1"), "/w/ws_1/chat?thread=4450");
  assert.equal(ideaHref(7, "ws_1"), "/w/ws_1/ideas?idea=7");
  assert.equal(scheduleHref(12, "ws_1"), "/w/ws_1/routines?schedule=12");
  assert.equal(feedbackHref(9, "ws_1"), "/w/ws_1/feedback?feedback=9");
  assert.equal(todoHref(5, "ws_1"), "/w/ws_1/todos?todo=5");

  assert.equal(readIntParam("?thread=4450", "thread"), 4450);
  assert.equal(readIntParam("?thread=abc", "thread"), null);
  assert.equal(withSearchParam("https://unison.cloud.run/w/ws_1/chat#msg-9", "thread", 4450), "/w/ws_1/chat?thread=4450#msg-9");
  assert.equal(
    withSearchParam("https://unison.cloud.run/w/ws_1/chat?thread=4450#msg-9", "thread", null, { clearHash: true }),
    "/w/ws_1/chat",
  );

  const participants = [{ id: 1, name: "Alex", emoji: "🦊" }];
  const now = Date.now();
  const threadHtml = renderWithTheme(
    React.createElement(
      MentionProvider,
      { participants, items: [], me: participants[0] },
      React.createElement(Chat, {
        workspaceId: "ws_1",
        messages: [
          { id: 4450, author_id: 1, body: "Thread root", created_at: now - 2000, reactions: [] },
          { id: 4462, parent_id: 4450, author_id: 1, body: "Thread reply", created_at: now - 1000, reactions: [] },
        ],
        activity: [],
        updateMessages: () => {},
        newAfter: 0,
        mention: null,
        onMentioned: () => {},
        items: [],
        participants,
        me: participants[0],
        call: () => Promise.resolve([]),
        onError: () => {},
        shown: null,
        requestedThread: { id: 4450, at: now },
      }),
    ),
  );
  assert.ok(threadHtml.includes('aria-label="Thread #4450"'));
  assert.ok(threadHtml.includes('aria-label="Copy link to thread #4450"'));
  assert.ok(threadHtml.includes("Thread reply"));

  const recurringHtml = renderWithTheme(
    React.createElement(
      MentionProvider,
      { participants, items: [], me: participants[0] },
      React.createElement(Recurring, {
        workspaceId: "ws_1",
        schedules: [{ id: 12, workspace_id: "ws_1", title: "Daily standup", body: "", cadence: "daily", next_due_at: now + 3600000 }],
        setSchedules: () => {},
        call: () => Promise.resolve(null),
        onError: () => {},
      }),
    ),
  );
  assert.ok(recurringHtml.includes("Daily standup"));

  const feedbackHtml = renderWithTheme(
    React.createElement(
      MentionProvider,
      { participants, items: [], me: participants[0] },
      React.createElement(Feedback, {
        workspaceId: "ws_1",
        feedback: [{ id: 9, workspace_id: "ws_1", title: "Fix dark border", body: "Details", kind: "bug", severity: "medium", status: "open", created_by: 1, created_at: now }],
        setFeedback: () => {},
        participants,
        call: () => Promise.resolve(null),
        onError: () => {},
      }),
    ),
  );
  assert.ok(feedbackHtml.includes("Fix dark border"));

  const todosHtml = renderWithTheme(
    React.createElement(
      MentionProvider,
      { participants, items: [], me: participants[0] },
      React.createElement(Todos, {
        workspaceId: "ws_1",
        todos: [{ id: 5, workspace_id: "ws_1", title: "Review PR", body: "", assignee_id: 1, status: "open", created_at: now }],
        setTodos: () => {},
        items: [],
        sections: [],
        participants,
        me: participants[0],
        workspace: { id: "ws_1", repos: [] },
        now,
        call: () => Promise.resolve(null),
        onError: () => {},
      }),
    ),
  );
  assert.ok(todosHtml.includes('id="todo-5"'));
  assert.ok(todosHtml.includes('aria-label="Copy link to TODO #5"'));
});

test("AppTheme renders GraphicalProvider with resolved colorMode and theme.css maps data-color-mode", () => {
  const html = renderToStaticMarkup(
    React.createElement(AppThemeModule.default, null, React.createElement("span", null, "themed")),
  );
  assert.ok(html.includes('class="graphical-theme"'));
  assert.ok(html.includes('data-color-mode="light"'));
  assert.ok(html.includes("themed"));

  const css = fs.readFileSync(path.join(srcRoot, "theme.css"), "utf8");
  assert.ok(css.includes(':root[data-color-mode="light"]'));
  assert.ok(css.includes(':root[data-color-mode="dark"]'));
  assert.ok(css.includes('[data-color-mode="dark"] .shot-dark'));
});

test("Markdown labels a #N reference to the current item as (this item), keeping cross-references compact (#467)", () => {
  const { MentionProvider } = MentionModule;
  const items = [
    { id: 42, number: 42, title: "Fix login", status: "in_progress" },
    { id: 7, number: 7, title: "Docs", status: "open" },
  ];
  const render = (text, currentItemNumber) =>
    renderWithTheme(
      React.createElement(
        MentionProvider,
        { participants: [], items, me: null },
        React.createElement(Markdown, { text, currentItemNumber }),
      ),
    );
  const html = render("Closing #42 now; see #7 and #999.", 42);
  assert.match(html, /class="md-item md-item-self"[^>]*title="#42: Fix login \(in progress\)"[^>]*>#42<span class="md-item-self-label"> \(this item\)<\/span><\/a>/);
  assert.match(html, /class="md-item"[^>]*title="#7: Docs \(open\)"[^>]*>#7<\/a>/);
  assert.match(html, /class="md-item"[^>]*title="Open backlog item #999"[^>]*>#999<\/a>/);
  assert.equal((html.match(/\(this item\)/g) || []).length, 1);
  // Without an item context, nothing is a self-reference.
  assert.doesNotMatch(render("Closing #42.", undefined), /this item/);
  // The memo re-renders when the current item changes, but only for text with a #.
  const { markdownPropsEqual } = MarkdownModule;
  const base = { text: "see #42", itemsByNumber: null, currentItemNumber: 42 };
  assert.equal(markdownPropsEqual(base, { ...base }), true);
  assert.equal(markdownPropsEqual(base, { ...base, currentItemNumber: 7 }), false);
  assert.equal(markdownPropsEqual({ ...base, text: "plain" }, { ...base, text: "plain", currentItemNumber: 7 }), true);
});

test("Markdown auto-links pull request references from the workspace's repositories (#472)", () => {
  const { MentionProvider } = MentionModule;
  const items = [{ id: 12, number: 12, title: "Item", status: "open" }];
  const render = (text, repos, currentItemNumber) =>
    renderWithTheme(
      React.createElement(
        MentionProvider,
        { participants: [], items, repos, me: null },
        React.createElement(Markdown, { text, currentItemNumber }),
      ),
    );
  const one = [{ url: "https://github.com/acme/app" }];
  const two = [{ url: "https://github.com/acme/app" }, { url: "https://github.com/acme/web" }];
  const ghe = [{ url: "https://git.corp.example/team/svc" }];

  const full = render("See https://github.com/acme/app/pull/123/files.", one);
  assert.match(full, /<a class="md-pr" href="https:\/\/github.com\/acme\/app\/pull\/123\/files" title="https:\/\/github.com\/acme\/app\/pull\/123\/files" target="_blank" rel="noopener noreferrer">acme\/app#123<\/a>\./);

  assert.match(render("Fixed in acme/app#123.", one), /<a class="md-pr" href="https:\/\/github.com\/acme\/app\/pull\/123"[^>]*>acme\/app#123<\/a>\./);
  assert.match(render("team/svc#4", ghe), /href="https:\/\/git.corp.example\/team\/svc\/pull\/4"/);
  assert.doesNotMatch(render("other/repo#5", ghe), /<a /);
  assert.match(render("other/repo#5", one), /href="https:\/\/github.com\/other\/repo\/pull\/5"/);

  assert.match(render("Merged PR #123 today", one), /PR <a class="md-pr" href="https:\/\/github.com\/acme\/app\/pull\/123"[^>]*>#123<\/a> today/);
  assert.doesNotMatch(render("Merged PR #123 today", two), /<a /);
  assert.doesNotMatch(render("Merged PR #123 today", []), /<a /);
  assert.doesNotMatch(render("PR 1-5 are done", one), /<a /);

  // Item links and the (this item) label are unaffected.
  const item = render("Closing #12, see acme/app#3", one, 12);
  assert.match(item, /class="md-item md-item-self"[^>]*>#12<span class="md-item-self-label"> \(this item\)<\/span>/);
  assert.match(item, /class="md-pr"[^>]*>acme\/app#3<\/a>/);

  // Not inside code or existing links.
  assert.doesNotMatch(render("`acme/app#1` and `PR #2`", one), /class="md-pr"/);
  assert.doesNotMatch(render("```\nacme/app#1\nhttps://github.com/acme/app/pull/1\n```", one), /class="md-pr"/);
  assert.match(render("[the fix](https://github.com/acme/app/pull/9)", one), />the fix<\/a>/);
  assert.doesNotMatch(render("[acme/app#9](https://example.com)", one), /class="md-pr"/);

  // The memo re-renders on a repository change only for text that can hold a reference.
  const { markdownPropsEqual } = MarkdownModule;
  const a = { text: "x", prContext: {} };
  assert.equal(markdownPropsEqual(a, { ...a, prContext: {} }), true);
  assert.equal(markdownPropsEqual({ ...a, text: "PR #1" }, { ...a, text: "PR #1", prContext: {} }), false);
  assert.equal(markdownPropsEqual({ ...a, text: "/pull/1" }, { ...a, text: "/pull/1", prContext: {} }), false);
});

test("Markdown renders <details>/<summary> blocks safely, falling back to literal text (#474)", () => {
  const md = (text) => renderWithTheme(React.createElement(Markdown, { text }));
  const html = md("Intro\n<details>\n<summary>Full **benchmark** table</summary>\n\n| run | p50 |\n| --- | --- |\n| a | 12 |\n\n</details>\nOutro");
  assert.match(html, /<p class="md-p">Intro<\/p><details class="md-details"><summary class="md-details-summary"><svg[^>]*md-details-chevron[^>]*>.*?<\/svg><span>Full <strong>benchmark<\/strong> table<\/span><\/summary><div class="md-details-body"><div class="md-table-wrap"/);
  assert.match(html, /<\/table><\/div><\/div><\/details><p class="md-p">Outro<\/p>/);
  assert.doesNotMatch(html, /&lt;details/);

  assert.match(md("<details open>\nshown\n</details>"), /<details class="md-details" open="">/);
  assert.match(md("<details>\nbody\n</details>"), /<span>Details<\/span>/);
  assert.match(md("<details>\n<details>\ninner\n</details>\n</details>"), /md-details-body"><details class="md-details">/);

  // Unclosed or attribute-carrying tags stay literal and nothing after is lost.
  const unclosed = md("<details>\n<summary>S</summary>\n\nkept text");
  assert.doesNotMatch(unclosed, /<details/);
  assert.match(unclosed, /&lt;details&gt;/);
  assert.match(unclosed, /kept text/);
  const attr = md('<details class="x">\nbody\n</details>\n\nafter');
  assert.doesNotMatch(attr, /<details/);
  assert.match(attr, /&lt;details class=&quot;x&quot;&gt;/);
  assert.match(attr, /after/);

  // Code fences and inline code are untouched.
  assert.doesNotMatch(md("```\n<details>\nx\n</details>\n```"), /<details/);
  assert.doesNotMatch(md("Use `<details>` here"), /<details/);
});

test("Artifact tables get a frame with overflow tools; other tables and wrapping rules stay plain (#475)", () => {
  const text = "| Long header name | Another long header |\n| --- | --- |\n| `src/a/very/long/path.js` | x |";
  const plain = renderWithTheme(React.createElement(Markdown, { text }));
  assert.match(plain, /<div class="md-table-wrap" role="region" aria-label="Table 1" tabindex="0"><table class="md-table">/);
  assert.doesNotMatch(plain, /md-table-frame/);
  const framed = renderWithTheme(React.createElement(Markdown, { text, tableTools: true }));
  assert.match(framed, /<div class="md-table-frame"><div class="md-table-viewport"><div class="md-table-wrap" role="region" aria-label="Table 1" tabindex="0"><table class="md-table">/);
  // No overflow is measured on the server, so no Expand control or fades.
  assert.doesNotMatch(framed, /Expand|fade-(left|right)/);

  const { markdownPropsEqual } = MarkdownModule;
  assert.equal(markdownPropsEqual({ text: "x" }, { text: "x", tableTools: true }), false);

  const css = fs.readFileSync(path.join(webRoot, "src/theme.css"), "utf8");
  assert.match(css, /\.md-table th \{[^}]*white-space: normal;[^}]*text-wrap: balance;/);
  assert.match(css, /\.md-table td \{\s*max-width: 36ch;/);
  assert.match(css, /\.md-table td :is\(code, a\) \{\s*overflow-wrap: anywhere;/);
  assert.match(css, /\.md-table-expanded thead th \{[^}]*position: sticky;/);
  assert.match(css, /@media print \{[^@]*\.md-table-tools/);
});

test("Feedback screen groups Open, In progress and a collapsed Closed drawer (#476)", () => {
  const { default: Feedback } = FeedbackModule;
  const report = (id, status, extra = {}) => ({ id, status, title: `Report ${id}`, kind: "bug", severity: "medium", created_by: 1, created_at: id, updated_at: id, ...extra });
  const html = renderWithTheme(
    React.createElement(Feedback, {
      feedback: [
        report(1, "open"),
        report(2, "promoted", { promoted_item_id: 20, promoted_item_number: 7 }),
        report(3, "resolved", { promoted_item_id: 21, promoted_item_number: 8, resolution_note: "Fixed it" }),
        report(4, "duplicate", { resolution_note: "same as feedback 1" }),
      ],
      setFeedback() {},
      participants: [{ id: 1, name: "Alex" }],
      call: async () => null,
      onError() {},
    }),
  );
  assert.match(html, /Open<span class="count">1<\/span>/);
  assert.match(html, /In progress<span class="count">1<\/span>/);
  assert.match(html, /<button type="button" class="group-head" aria-expanded="false">[\s\S]*?Closed<\/span><span class="count">2<\/span>/);
  assert.ok(html.includes("Report 2") && !html.includes("Report 3") && !html.includes("Report 4"), "closed reports stay in the drawer");
});

test("Kanban cards show the waiting chip, in the accent tone when it waits on me (#478)", () => {
  const { default: Kanban } = KanbanModule;
  const card = (id, status, position) => ({ id, number: id, title: `Item ${id}`, status, position, prs: [], needs: [], created_by: 1, created_at: 1, updated_at: 1 });
  const reorder = { arrange: (_g, l) => l, classesFor: () => [], isLifted: () => false, pointerDown() {}, keyDown() {} };
  const waiting = new Map([
    [1, [{ id: 1, item_id: 1, assignee_id: 7, assignee_name: "Alex", title: "OK?" }]],
    [5, [{ id: 2, item_id: 5, assignee_id: 8, assignee_name: "Bo", title: "Design" }]],
  ]);
  const html = renderWithTheme(
    React.createElement(Kanban, {
      groups: { in_progress: [card(5, "in_progress", 1)], open: [card(1, "open", 2)], paused: [] },
      done: [],
      pending: [],
      participants: [],
      me: { id: 7 },
      repos: [],
      run() {},
      reorder,
      waiting,
      onOpen() {},
      onAdd() {},
    }),
  );
  assert.match(html, /<span class="chip waiting-chip waiting-chip-mine" title="Waiting on you: OK\?">Needs you<\/span>/);
  assert.match(html, /<span class="chip waiting-chip" title="Waiting on @Bo: Design">Waiting on @Bo<\/span>/);
});

test("Message details render folded under the body, outside the long-message fold (#473)", () => {
  const { default: MessageDetails, detailsLineCount } = MessageDetailsModule;
  assert.equal(detailsLineCount(""), 0);
  assert.equal(detailsLineCount("  a\nb\n"), 2);
  assert.ok(!renderWithTheme(React.createElement(MessageDetails, { details: "   " })).includes("msg-details"));
  const html = renderWithTheme(React.createElement(MessageDetails, { details: "ok pkg/a\nFAIL pkg/b" }));
  assert.match(html, /<details class="msg-details"><summary class="msg-details-summary">/, "closed by default, native details");
  assert.ok(!/<details[^>]* open/.test(html), "collapsed");
  assert.match(html, /Details<span class="msg-details-count">2 lines<\/span>/);
  assert.ok(html.includes("FAIL pkg/b"), "content stays in the DOM for find-in-page");

  const chat = fs.readFileSync(path.join(webRoot, "src/Chat.jsx"), "utf8");
  assert.ok(chat.indexOf("<MessageDetails") > chat.indexOf("</MessageFold>"), "the fold wraps the body only");
  const dialog = fs.readFileSync(path.join(webRoot, "src/BacklogItemDialog.jsx"), "utf8");
  assert.equal((dialog.match(/<MessageDetails /g) || []).length, 2, "item thread rows and idea comments");
});

test("Artifacts name an agent's sponsor in the list and its sponsor and model in the viewer (#484)", () => {
  const { default: Artifacts } = ArtifactsModule;
  const people = [
    { id: 1, name: "Alex", emoji: "🦊" },
    { id: 2, name: "Quill", emoji: "🪶", sponsor: { display_name: "Alex" }, model: "Opus" },
    { id: 3, name: "Tern", emoji: "🐦", sponsor: { display_name: "Ada" } },
  ];
  const art = (id, name, uploaded_by, updated_by, extra = {}) => ({
    id, name, title: name, version: updated_by ? 2 : 1, size: 10, mime_type: "text/markdown", sha256: "x",
    url: `/w/demo/artifacts/${name}`, raw_url: `/raw/${name}`, created_at: Date.now(), updated_at: Date.now(),
    uploaded_by, updated_by, ...extra,
  });
  const artifacts = [
    art(1, "plan.md", 2, 0, { uploader_name: "Quill", uploader_emoji: "🪶" }),
    art(2, "notes.md", 1, 0, { uploader_name: "Alex", uploader_emoji: "🦊" }),
    art(3, "spec.md", 1, 3, { uploader_name: "Alex", uploader_emoji: "🦊", updater_name: "Tern", updater_emoji: "🐦" }),
    art(4, "orphan.md", 9, 0, { uploader_name: "Gone", uploader_emoji: "👻" }),
  ];
  const props = { artifacts, setArtifacts: () => {}, items: [], participants: people, workspace: { id: "demo" }, token: "", call: () => Promise.resolve([]), onError: () => {} };
  const list = renderWithTheme(React.createElement(Artifacts, props));
  const row = (name) => list.slice(list.indexOf(name), list.indexOf("artifact-row-actions", list.indexOf(name)));
  assert.match(row("plan.md"), /by 🪶 Quill<span class="agent-of"> · agent of Alex<\/span>/);
  assert.ok(!row("notes.md").includes("agent of"), "human uploads unchanged");
  assert.match(row("spec.md"), /by 🐦 Tern<span class="agent-of"> · agent of Ada<\/span>/, "the updater is the shown actor");
  assert.ok(row("orphan.md").includes("by 👻 Gone") && !row("orphan.md").includes("agent-of"), "unknown participant falls back");

  const viewer = (file) => {
    const html = renderWithTheme(React.createElement(Artifacts, { ...props, artifactFile: file }));
    return html.slice(html.indexOf("artifact-meta-facts"), html.indexOf("artifact-meta-actions"));
  };
  assert.match(viewer("plan.md"), /by 🪶 Quill<span class="agent-of"> \(agent of Alex · Opus\)<\/span>/);
  assert.match(viewer("spec.md"), /by 🐦 Tern<span class="agent-of"> \(agent of Ada\)<\/span>/, "no model: no trailing separator");
  assert.ok(!viewer("notes.md").includes("agent-of"));
});

test("Copy Markdown copies the raw body only, and hides for an empty body (#485)", () => {
  const { default: CopyMarkdownButton } = CopyMarkdownModule;
  const html = renderWithTheme(React.createElement(CopyMarkdownButton, { text: "**bold** [link](https://x.test)", className: "msg-action" }));
  assert.ok(html.includes('aria-label="Copy message as Markdown"'));
  assert.ok(html.includes('title="Copy Markdown"'));
  assert.ok(html.includes("msg-action"));
  assert.ok(!html.includes("data-copied"), "idle until a copy succeeds");
  assert.ok(!renderWithTheme(React.createElement(CopyMarkdownButton, { text: "" })).includes("<button"), "no button for an empty body");
  const chat = fs.readFileSync(path.join(webRoot, "src/Chat.jsx"), "utf8");
  assert.ok(chat.includes("<CopyMarkdownButton text={message.body}"), "copies message.body, not details");
});

test("own messages get a Delete action; tombstones keep their replies but say nothing (#489)", () => {
  const { default: Chat } = ChatModule;
  const participants = [
    { id: 1, name: "Ada", emoji: "🦊" },
    { id: 2, name: "Bob", emoji: "🐻" },
  ];
  const now = Date.now();
  const html = renderWithTheme(
    React.createElement(Chat, {
      workspaceId: "ws_test",
      messages: [
        { id: 1, author_id: 1, body: "", details: "", created_at: now, reactions: [], deleted: true },
        { id: 2, author_id: 2, body: "Reply under the tombstone", parent_id: 1, created_at: now, reactions: [] },
        { id: 3, author_id: 1, body: "Mine", created_at: now, reactions: [] },
        { id: 4, author_id: 2, body: "Theirs", created_at: now, reactions: [] },
      ],
      activity: [],
      updateMessages: () => {},
      newAfter: 0,
      mention: null,
      onMentioned: () => {},
      items: [],
      participants,
      me: participants[0],
      call: () => Promise.resolve([]),
      onError: () => {},
      shown: null,
    }),
  );
  assert.ok(html.includes("Message deleted"), "tombstone label");
  assert.ok(html.includes("msg-deleted"));
  assert.ok(!html.includes('aria-label="Message #1"'), "a tombstone has no toolbar");
  assert.match(html, /1 reply/i, "the tombstone still shows its thread");
  const deletes = html.match(/aria-label="Delete message"/g) || [];
  assert.equal(deletes.length, 1, "only your own live message can be deleted");
  const mine = html.indexOf('aria-label="Message #3"');
  const theirs = html.indexOf('aria-label="Message #4"');
  const del = html.indexOf('aria-label="Delete message"');
  assert.ok(mine < del && del < theirs, "the Delete action is on message #3");
});
