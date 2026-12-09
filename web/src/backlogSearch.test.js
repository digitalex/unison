import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { filterBacklogItems, matchesBacklogQuery, normalizeBacklogQuery } from "./backlogSearch.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");

let vite;
let GraphicalProvider;
let graphicalTheme;
let Backlog;
let BacklogViewModule;
let ShortcutsModule;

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
  Backlog = (await vite.ssrLoadModule("/src/Backlog.jsx")).default;
  BacklogViewModule = await vite.ssrLoadModule("/src/backlogView.jsx");
  ShortcutsModule = await vite.ssrLoadModule("/src/shortcuts.jsx");
});

after(async () => {
  await vite?.close();
});

function renderWithTheme(element) {
  return renderToStaticMarkup(
    React.createElement(GraphicalProvider, { document: graphicalTheme, colorMode: "light" }, element),
  );
}

function withBrowserGlobals(initialStorage, fn) {
  const map = new Map(Object.entries(initialStorage));
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  const prevWin = globalThis.window;
  const prevStorage = globalThis.localStorage;
  const prevDoc = globalThis.document;
  globalThis.localStorage = storage;
  globalThis.window = {
    location: { href: "https://unison.example/w/demo", pathname: "/w/demo", search: "", hash: "" },
    history: { pushState() {}, replaceState() {}, go() {} },
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = {
    querySelector: () => null,
    querySelectorAll: () => [],
    getElementById: () => null,
    documentElement: { classList: { add() {}, remove() {}, contains: () => false } },
  };
  try {
    return fn(storage);
  } finally {
    globalThis.window = prevWin;
    globalThis.localStorage = prevStorage;
    globalThis.document = prevDoc;
  }
}

test("matchesBacklogQuery and filterBacklogItems match title, body, #number, number, and PR refs", () => {
  const items = [
    {
      id: 501,
      number: 7,
      title: "Add Backlog search box",
      body: "Client-side filtering across List and Kanban views.",
      status: "open",
      position: 1,
      prs: [],
    },
    {
      id: 502,
      number: 42,
      title: "Harden OAuth PKCE redirect",
      body: "Validate state parameter and ephemeral loopback callback.",
      status: "in_progress",
      position: 2,
      prs: [{ id: 1, url: "https://github.com/DigitalEx/Unison/pull/223" }],
    },
    {
      id: 503,
      number: 0, // legacy item where number is 0 and id is used
      title: "Paused schema migration",
      body: "Wait for replica catchup.",
      status: "paused",
      position: 3,
      prs: [{ id: 2, url: "https://github.com/acme/ops.git/pull/91/files" }],
    },
    {
      id: "pending-1700000000",
      title: "Optimistic pending row",
      body: "",
      status: "open",
      prs: [],
    },
  ];

  assert.equal(normalizeBacklogQuery("  #42  "), "#42");
  assert.equal(normalizeBacklogQuery("   "), "");
  assert.equal(filterBacklogItems(items, ""), items);
  assert.equal(filterBacklogItems(items, "  \t "), items);

  // Title & body case-insensitive substring
  assert.deepEqual(
    filterBacklogItems(items, "KANBAN").map((x) => x.id),
    [501],
  );
  assert.deepEqual(
    filterBacklogItems(items, "  loopback callback ").map((x) => x.id),
    [502],
  );

  // Per-workspace item number (#N and N) & legacy id fallback
  assert.deepEqual(
    filterBacklogItems(items, "#42").map((x) => x.id),
    [502],
  );
  assert.deepEqual(
    filterBacklogItems(items, "42").map((x) => x.id),
    [502],
  );
  assert.deepEqual(
    filterBacklogItems(items, "#7").map((x) => x.id),
    [501],
  );
  assert.deepEqual(
    filterBacklogItems(items, "#503").map((x) => x.id),
    [503],
  );
  assert.equal(matchesBacklogQuery(items[3], "#0"), false);

  // Linked GitHub PR URL, owner/repo#N, repo#N, and #N
  for (const prQuery of [
    "https://github.com/digitalex/unison/pull/223",
    "digitalex/unison#223",
    "UNISON#223",
    "#223",
    "223",
  ]) {
    assert.deepEqual(
      filterBacklogItems(items, prQuery).map((x) => x.id),
      [502],
      `expected query ${prQuery} to match item 502`,
    );
  }
  for (const prQuery of ["acme/ops#91", "ops#91", "#91"]) {
    assert.deepEqual(
      filterBacklogItems(items, prQuery).map((x) => x.id),
      [503],
      `expected query ${prQuery} to match item 503`,
    );
  }

  assert.deepEqual(filterBacklogItems(items, "nonexistent-needle"), []);
});

test("List view surfaces matches inside collapsed groups (including recurring runs) without mutating localStorage and disables reordering", () => {
  const now = Date.now();
  const participants = [{ id: 1, name: "Alex", emoji: "🦊" }];
  const items = [
    { id: 1, number: 1, title: "Active feature", body: "", status: "in_progress", position: 1, created_by: 1, created_at: now, prs: [], needs: [] },
    { id: 2, number: 2, title: "Paused investigation", body: "Needs secret rotation", status: "paused", position: 2, created_by: 1, created_at: now, prs: [], needs: [] },
    { id: 3, number: 3, title: "Open polish item", body: "", status: "open", position: 3, created_by: 1, created_at: now, prs: [], needs: [] },
    { id: 4, number: 18, title: "Nightly audit run", body: "Found TLS expiry warning", status: "done", schedule_id: 9, closed_at: now - 86400000, created_by: 1, created_at: now - 90000000, prs: [], needs: [] },
    { id: 5, number: 25, title: "Nightly audit run", body: "All green", status: "done", schedule_id: 9, closed_at: now - 1000, created_by: 1, created_at: now - 5000, prs: [], needs: [] },
  ];

  const savedCollapsed = JSON.stringify({ in_progress: true, paused: true, open: true, done: true });

  // 1. Without search: all collapsed groups stay collapsed (rows hidden) and saved preference is intact.
  withBrowserGlobals({ "unison.backlog.view": "list", "unison.backlog.collapsed": savedCollapsed }, (storage) => {
    const html = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [{ id: 1, url: "https://github.com/digitalex/unison" }] },
        call: () => Promise.resolve([]),
        onError: () => {},
      }),
    );
    assert.ok(html.includes('aria-label="Search backlog"'));
    assert.equal(html.includes('aria-label="Clear search"'), false);
    assert.equal(html.includes("Paused investigation"), false, "Collapsed paused group should hide its row when not searching");
    assert.equal(html.includes("Nightly audit run"), false, "Collapsed done group should hide its rows when not searching");
    assert.equal(storage.getItem("unison.backlog.collapsed"), savedCollapsed);
  });

  // 2. Uncollapsed default list view renders reorder grips when not filtering.
  withBrowserGlobals({ "unison.backlog.view": "list" }, () => {
    const html = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [] },
        call: () => Promise.resolve([]),
        onError: () => {},
      }),
    );
    assert.ok(html.includes('class="grip"'), "Priority list without filter must render drag/keyboard reorder grips");
  });

  // 3. Active search surfaces older recurring run in collapsed Done group & collapsed Paused item, hides 0-match groups, disables reorder grips, and leaves localStorage untouched.
  withBrowserGlobals({ "unison.backlog.view": "list", "unison.backlog.collapsed": savedCollapsed }, (storage) => {
    const html = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [] },
        call: () => Promise.resolve([]),
        onError: () => {},
        initialSearch: "TLS expiry",
      }),
    );
    assert.ok(html.includes('aria-label="Clear search"'), "Clear (X) button must appear when query is non-empty");
    assert.ok(html.includes("#18"), "Older matching recurring run #18 in collapsed Done group must appear");
    assert.equal(html.includes("#25"), false, "Non-matching newer recurring run #25 must be filtered out before display");
    assert.equal(html.includes("Active feature"), false);
    assert.equal(html.includes('class="grip"'), false, "Reorder grips must be disabled while filtering");
    assert.equal(storage.getItem("unison.backlog.collapsed"), savedCollapsed, "Search must not mutate saved collapse preferences");

    const pausedHtml = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [] },
        call: () => Promise.resolve([]),
        onError: () => {},
        initialSearch: "secret rotation",
      }),
    );
    assert.ok(pausedHtml.includes("Paused investigation"), "Collapsed Paused group must expand visually for matching item");
    assert.equal(pausedHtml.includes('class="grip"'), false, "Reorder grips must remain disabled on matched queued item");
    assert.equal(storage.getItem("unison.backlog.collapsed"), savedCollapsed);
  });

  // 4. Zero-match query in List view renders clear empty-match state with Clear button.
  withBrowserGlobals({ "unison.backlog.view": "list" }, () => {
    const html = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [] },
        call: () => Promise.resolve([]),
        onError: () => {},
        initialSearch: "zzz-missing",
      }),
    );
    assert.ok(html.includes('No items matching &quot;zzz-missing&quot;.'));
    assert.ok(html.includes(">Clear</button>"));
  });
});

test("Kanban view filters across columns, bypasses Done 10-item cap, disables reorder grips, and shows empty-match state", () => {
  const now = Date.now();
  const participants = [{ id: 1, name: "Alex", emoji: "🦊" }];
  const openItems = [
    { id: 1, number: 1, title: "Open board card", body: "", status: "open", position: 1, created_by: 1, created_at: now, prs: [{ id: 10, url: "https://github.com/digitalex/unison/pull/404" }], needs: [] },
  ];
  const doneItems = Array.from({ length: 14 }, (_, idx) => ({
    id: 100 + idx,
    number: 100 + idx,
    title: `Completed batch job ${idx + 1}`,
    body: "Batch archive summary",
    status: "done",
    closed_at: now - idx * 1000,
    created_by: 1,
    created_at: now - 50000,
    prs: [],
    needs: [],
  }));
  const items = [...openItems, ...doneItems];

  // Without search: Done column caps at 10 cards and renders "Show all 14", and open card has reorder grip.
  withBrowserGlobals({ "unison.backlog.view": "kanban" }, () => {
    const html = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [{ id: 1, url: "https://github.com/digitalex/unison" }] },
        call: () => Promise.resolve([]),
        onError: () => {},
      }),
    );
    assert.ok(html.includes("Show all 14"));
    assert.equal(html.includes("#113"), false, "14th Done item should be capped behind Show all 14 when not searching");
    assert.ok(html.includes('class="kcard-grip"'), "Kanban open card should have reorder grip when not searching");
  });

  // With search matching all 14 Done items: Done cap is bypassed so all 14 appear immediately!
  withBrowserGlobals({ "unison.backlog.view": "kanban" }, () => {
    const html = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [{ id: 1, url: "https://github.com/digitalex/unison" }] },
        call: () => Promise.resolve([]),
        onError: () => {},
        initialSearch: "batch archive",
      }),
    );
    assert.equal(html.includes("Show all 14"), false, "Show all button should be hidden while search bypasses Done cap");
    assert.ok(html.includes("#100"));
    assert.ok(html.includes("#113"), "14th Done item must appear immediately when matching search");
  });

  // With search matching Open card via PR reference: reorder grip is disabled.
  withBrowserGlobals({ "unison.backlog.view": "kanban" }, () => {
    const html = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [{ id: 1, url: "https://github.com/digitalex/unison" }] },
        call: () => Promise.resolve([]),
        onError: () => {},
        initialSearch: "unison#404",
      }),
    );
    assert.ok(html.includes("Open board card"));
    assert.equal(html.includes('class="kcard-grip"'), false, "Kanban reorder grip must be disabled while filtering");
  });

  // Zero-match query in Kanban view renders empty-match state with Clear button.
  withBrowserGlobals({ "unison.backlog.view": "kanban" }, () => {
    const html = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [] },
        call: () => Promise.resolve([]),
        onError: () => {},
        initialSearch: "no-kanban-match",
      }),
    );
    assert.ok(html.includes('No items matching &quot;no-kanban-match&quot;.'));
    assert.ok(html.includes(">Clear</button>"));
  });
});

test("BacklogSearch Escape, Clear (X) button, BacklogSearchEmpty Clear button, and shortcut suppression", () => {
  const { BacklogSearch, BacklogSearchEmpty, handleBacklogSearchKeyDown } = BacklogViewModule;
  const { shouldIgnoreShortcut } = ShortcutsModule;

  // Rendered DOM check for filled vs empty BacklogSearch and BacklogSearchEmpty
  const filledHtml = renderWithTheme(React.createElement(BacklogSearch, { value: "oauth", onChange: () => {} }));
  assert.ok(filledHtml.includes('type="search"'));
  assert.ok(filledHtml.includes('aria-label="Search backlog"'));
  assert.ok(filledHtml.includes('value="oauth"'));
  assert.ok(filledHtml.includes('aria-label="Clear search"'), "Clear (X) button must render when value is non-empty");

  const emptyHtml = renderWithTheme(React.createElement(BacklogSearch, { value: "", onChange: () => {} }));
  assert.equal(emptyHtml.includes('aria-label="Clear search"'), false, "Clear (X) button must not render when query is empty");

  const emptyStateHtml = renderWithTheme(React.createElement(BacklogSearchEmpty, { query: "missing", onClear: () => {} }));
  assert.ok(emptyStateHtml.includes('role="status"'));
  assert.ok(emptyStateHtml.includes("No items matching &quot;missing&quot;."));
  assert.ok(emptyStateHtml.includes(">Clear</button>"));

  // Non-empty BacklogSearch: Escape clears query & stops propagation without blurring.
  let latestValue = "oauth";
  let prevented = false;
  let stopped = false;
  let blurred = false;
  handleBacklogSearchKeyDown(
    {
      key: "Escape",
      preventDefault: () => (prevented = true),
      stopPropagation: () => (stopped = true),
      currentTarget: { blur: () => (blurred = true) },
    },
    latestValue,
    (v) => (latestValue = v),
  );
  assert.equal(latestValue, "", "Escape on non-empty input must clear the query");
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(blurred, false, "Escape on non-empty input should clear first without blurring");

  // Empty BacklogSearch: Escape blurs the input & stops propagation.
  prevented = false;
  stopped = false;
  blurred = false;
  handleBacklogSearchKeyDown(
    {
      key: "Escape",
      preventDefault: () => (prevented = true),
      stopPropagation: () => (stopped = true),
      currentTarget: { blur: () => (blurred = true) },
    },
    "",
    (v) => (latestValue = v),
  );
  assert.equal(prevented, true);
  assert.equal(stopped, true);
  assert.equal(blurred, true, "Escape on empty search input must blur the input");

  // Global single-key shortcuts (1-6, c, ?) are ignored when typing inside the search <input>.
  withBrowserGlobals({}, () => {
    const fakeInputTarget = {
      isContentEditable: false,
      closest: (selector) => (selector.includes("input") ? {} : null),
    };
    for (const key of ["1", "2", "3", "4", "5", "6", "c", "C", "?"]) {
      assert.equal(
        shouldIgnoreShortcut({
          key,
          target: fakeInputTarget,
          defaultPrevented: false,
          repeat: false,
          isComposing: false,
          metaKey: false,
          ctrlKey: false,
          altKey: false,
        }),
        true,
        `Shortcut "${key}" must be suppressed while typing in search input`,
      );
    }
  });
});
