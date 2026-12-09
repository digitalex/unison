import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createServer } from "vite";
import { isOnDemand, normalizeRoutinesLocation, sortSchedules, withSchedule } from "./routines.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const webRoot = path.resolve(__dirname, "..");

let vite;
let GraphicalProvider;
let graphicalTheme;
let RoutinesModule;
let Backlog;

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
  RoutinesModule = await vite.ssrLoadModule("/src/Recurring.jsx");
  Backlog = (await vite.ssrLoadModule("/src/Backlog.jsx")).default;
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

test("normalizeRoutinesLocation redirects /w/:id/recurring to /w/:id/routines keeping search and hash", () => {
  assert.deepEqual(
    normalizeRoutinesLocation({ pathname: "/w/demo/recurring", search: "", hash: "" }),
    { pathname: "/w/demo/routines", url: "/w/demo/routines" },
  );
  assert.deepEqual(
    normalizeRoutinesLocation({ pathname: "/w/demo/recurring/", search: "?foo=1&bar=2", hash: "#top" }),
    { pathname: "/w/demo/routines", url: "/w/demo/routines?foo=1&bar=2#top" },
  );
  assert.equal(normalizeRoutinesLocation({ pathname: "/w/demo/routines", search: "?foo=1", hash: "" }), null);
  assert.equal(normalizeRoutinesLocation({ pathname: "/w/demo/artifacts/recurring", search: "", hash: "" }), null);
  assert.equal(normalizeRoutinesLocation({ pathname: "/w/demo", search: "", hash: "" }), null);
});

test("sortSchedules and withSchedule order timed routines soonest-first and on_demand routines after them", () => {
  const manualEarlyId = { id: 1, title: "Release checklist", cadence: "on_demand", next_due_at: 0 };
  const daily = { id: 2, title: "Daily triage", cadence: "daily", next_due_at: 2000 };
  const hourly = { id: 3, title: "Hourly health", cadence: "hourly", next_due_at: 1000 };
  const manualLaterId = { id: 4, title: "Postmortem template", cadence: "on_demand", next_due_at: 0 };

  assert.equal(isOnDemand(manualEarlyId), true);
  assert.equal(isOnDemand(daily), false);

  assert.deepEqual(
    sortSchedules([manualLaterId, daily, manualEarlyId, hourly]).map((s) => s.id),
    [3, 2, 1, 4],
  );

  // Switching daily (#2) to on_demand moves it after remaining timed routine (#3) in ID order with #1 and #4.
  const updated = withSchedule([hourly, daily, manualEarlyId, manualLaterId], {
    ...daily,
    cadence: "on_demand",
    next_due_at: 0,
  });
  assert.deepEqual(
    updated.map((s) => s.id),
    [3, 1, 2, 4],
  );
});

test("Routines screen renders On demand chip, omits next metadata on on_demand rows, and sorts them after timed rows", () => {
  const { default: Routines, cadenceLabel, nextLabel } = RoutinesModule;
  const now = Date.now();
  const manual = { id: 1, title: "Cut release", cadence: "on_demand", next_due_at: 0 };
  const daily = { id: 2, title: "Morning triage", cadence: "daily", next_due_at: now + 3600000 };

  assert.equal(cadenceLabel(manual), "On demand");
  assert.equal(nextLabel(manual), "");
  assert.ok(nextLabel(daily).startsWith("next "));

  const emptyHtml = renderWithTheme(
    React.createElement(Routines, {
      schedules: [],
      setSchedules: () => {},
      call: () => Promise.resolve([]),
      onError: () => {},
    }),
  );
  assert.ok(emptyHtml.includes('aria-label="Routines"'));
  assert.ok(emptyHtml.includes('aria-label="New routine"'));
  assert.ok(emptyHtml.includes("No routines yet."));

  // Pass on_demand first in array: Routines must render timed daily row before on_demand row.
  const listHtml = renderWithTheme(
    React.createElement(Routines, {
      schedules: [manual, daily],
      setSchedules: () => {},
      call: () => Promise.resolve([]),
      onError: () => {},
    }),
  );
  const dailyIdx = listHtml.indexOf("Morning triage");
  const manualIdx = listHtml.indexOf("Cut release");
  assert.ok(dailyIdx !== -1 && manualIdx !== -1 && dailyIdx < manualIdx, "Timed routine must render before on-demand routine");
  assert.ok(listHtml.includes(">On demand</span>"));
  assert.equal((listHtml.match(/class="meta"/g) || []).length, 1, "Only timed routine should render next ... meta");
});

test("Backlog List and Kanban views label completed routine runs section as Done (routines)", () => {
  const now = Date.now();
  const participants = [{ id: 1, name: "Alex", emoji: "🦊" }];
  const items = [
    { id: 1, number: 1, title: "Regular completed item", body: "", status: "done", closed_at: now - 1000, created_by: 1, created_at: now - 5000, prs: [], needs: [] },
    { id: 2, number: 2, title: "Release checklist", body: "On-demand run", status: "done", schedule_id: 7, closed_at: now - 500, created_by: 1, created_at: now - 4000, prs: [], needs: [] },
  ];

  withBrowserGlobals({ "unison.backlog.view": "list" }, () => {
    const listHtml = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [] },
        call: () => Promise.resolve([]),
        onError: () => {},
      }),
    );
    assert.ok(listHtml.includes("Done (routines)"), "List view must label routine runs group Done (routines)");
    assert.equal(listHtml.includes("Done (recurring)"), false);
  });

  withBrowserGlobals({ "unison.backlog.view": "kanban" }, () => {
    const kanbanHtml = renderWithTheme(
      React.createElement(Backlog, {
        items,
        participants,
        me: participants[0],
        workspace: { id: "demo", repos: [] },
        call: () => Promise.resolve([]),
        onError: () => {},
      }),
    );
    assert.ok(kanbanHtml.includes("Done (routines)"), "Kanban view must label routine runs sub-section Done (routines)");
    assert.equal(kanbanHtml.includes("Done (recurring)"), false);
  });
});
