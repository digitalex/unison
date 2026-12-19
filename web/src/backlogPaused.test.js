import test from "node:test";
import assert from "node:assert/strict";
import { isPausedExpanded, partitionPaused } from "./backlogPaused.js";

const it = (id, status, position) => ({ id, status, position });

test("paused items are split out of the column, both halves keeping priority order", () => {
  const { open, paused } = partitionPaused([it(1, "open", 1), it(2, "paused", 2), it(3, "open", 3), it(4, "paused", 4)]);
  assert.deepEqual(open.map((x) => x.id), [1, 3]);
  assert.deepEqual(paused.map((x) => x.id), [2, 4]);
});

test("no paused items means an empty paused list", () => {
  assert.deepEqual(partitionPaused([it(1, "open", 1)]).paused, []);
  assert.deepEqual(partitionPaused(), { open: [], paused: [] });
});

test("Paused is collapsed by default, follows the toggle, and opens while searching", () => {
  assert.equal(isPausedExpanded(false), false);
  assert.equal(isPausedExpanded(undefined), false);
  assert.equal(isPausedExpanded(true), true);
  assert.equal(isPausedExpanded(false, true), true);
  // The user's choice is not changed by the search: it comes back after.
  const saved = false;
  assert.equal(isPausedExpanded(saved, true), true);
  assert.equal(isPausedExpanded(saved, false), false);
});
