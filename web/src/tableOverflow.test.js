import { test } from "node:test";
import assert from "node:assert/strict";
import { NO_OVERFLOW, sameEdges, stickyFirstColumn, tableEdges } from "./tableOverflow.js";

test("tableEdges: a table that fits (within sub-pixel slack) has no cues (#475)", () => {
  assert.equal(tableEdges({ scrollLeft: 0, scrollWidth: 600, clientWidth: 600 }), NO_OVERFLOW);
  assert.equal(tableEdges({ scrollLeft: 0, scrollWidth: 600.5, clientWidth: 600 }), NO_OVERFLOW);
  assert.equal(tableEdges({ scrollLeft: 0, scrollWidth: 0, clientWidth: 0 }), NO_OVERFLOW);
  assert.equal(tableEdges(), NO_OVERFLOW);
});

test("tableEdges: fades track the scroll position at both ends (#475)", () => {
  const box = { scrollWidth: 1000, clientWidth: 600 };
  assert.deepEqual(tableEdges({ ...box, scrollLeft: 0 }), { overflows: true, fadeLeft: false, fadeRight: true });
  assert.deepEqual(tableEdges({ ...box, scrollLeft: 200 }), { overflows: true, fadeLeft: true, fadeRight: true });
  assert.deepEqual(tableEdges({ ...box, scrollLeft: 400 }), { overflows: true, fadeLeft: true, fadeRight: false });
  assert.deepEqual(tableEdges({ ...box, scrollLeft: 399.5 }), { overflows: true, fadeLeft: true, fadeRight: false });
  assert.deepEqual(tableEdges({ ...box, scrollLeft: -200 }), { overflows: true, fadeLeft: true, fadeRight: true });
});

test("sameEdges and stickyFirstColumn (#475)", () => {
  assert.equal(sameEdges(NO_OVERFLOW, { overflows: false, fadeLeft: false, fadeRight: false }), true);
  assert.equal(sameEdges(NO_OVERFLOW, { overflows: true, fadeLeft: false, fadeRight: true }), false);
  assert.equal(stickyFirstColumn(300, 900), true);
  assert.equal(stickyFirstColumn(301, 900), false);
  assert.equal(stickyFirstColumn(0, 900), false);
  assert.equal(stickyFirstColumn(100, 0), false);
});
