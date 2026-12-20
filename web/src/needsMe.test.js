import { test } from "node:test";
import assert from "node:assert/strict";
import { filterNeedsMe, needsMe, nextSnoozeEnd, waitingByItem, waitingLabel } from "./needsMe.js";

const ME = 1;
const now = 1000;
const items = [
  { id: 10, status: "open" },
  { id: 11, status: "open" },
  { id: 12, status: "in_progress", assignee_id: ME },
  { id: 13, status: "paused" },
  { id: 14, status: "done", assignee_id: ME },
  { id: 15, status: "open", assignee_id: 2 },
];
const todos = [
  { id: 1, item_id: 10, assignee_id: ME, assignee_name: "Me", status: "open", title: "OK?" },
  { id: 2, item_id: 11, assignee_id: ME, assignee_name: "Me", status: "open", title: "Later", snoozed_until: now + 50 },
  { id: 3, item_id: 13, assignee_id: 2, assignee_name: "Bo", status: "open", title: "Design", snoozed_until: now + 50 },
  { id: 4, item_id: 15, assignee_id: ME, assignee_name: "Me", status: "done", title: "Old" },
  { id: 5, item_id: 13, assignee_id: ME, assignee_name: "Me", status: "open", kind: "section_item", title: "Surfaced" },
  { id: 6, assignee_id: ME, status: "open", title: "Loose" },
];

test("needs me: assigned, or an open unsnoozed TODO for me; never done", () => {
  const waiting = waitingByItem(todos, ME, now);
  assert.deepEqual(filterNeedsMe(items, waiting, ME).map((it) => it.id), [10, 12]);
  assert.equal(needsMe(items[4], waiting, ME), false);
  assert.equal(needsMe(items[0], waiting, 0), false);
});

test("my snooze hides my blocker until it ends; others still see it", () => {
  assert.equal(waitingByItem(todos, ME, now).has(11), false);
  assert.deepEqual(waitingByItem(todos, 2, now).get(11).map((td) => td.id), [2]);
  // Someone else's snoozed TODO still shows to me.
  assert.deepEqual(waitingByItem(todos, ME, now).get(13).map((td) => td.id), [3]);
  const later = waitingByItem(todos, ME, now + 50);
  assert.deepEqual(filterNeedsMe(items, later, ME).map((it) => it.id), [10, 11, 12]);
});

test("nextSnoozeEnd: the earliest of my snoozes still running", () => {
  assert.equal(nextSnoozeEnd(todos, ME, now), now + 50);
  assert.equal(nextSnoozeEnd(todos, ME, now + 50), 0);
  assert.equal(nextSnoozeEnd([...todos, { item_id: 10, assignee_id: ME, status: "open", snoozed_until: now + 5 }], ME, now), now + 5);
});

test("waitingLabel: Needs you when I'm among those waited on", () => {
  const me = { assignee_id: ME, assignee_name: "Me", title: "a" };
  const bo = { assignee_id: 2, assignee_name: "Bo", title: "b" };
  const cy = { assignee_id: 3, assignee_name: "Cy", title: "c" };
  assert.deepEqual(waitingLabel([bo], ME), { mine: false, text: "Waiting on @Bo", title: "Waiting on @Bo: b" });
  assert.equal(waitingLabel([bo, cy, bo], ME).text, "Waiting on @Bo, @Cy");
  assert.equal(waitingLabel([me], ME).text, "Needs you");
  assert.equal(waitingLabel([me, me], ME).text, "Needs you");
  assert.equal(waitingLabel([me, bo], ME).text, "Needs you · @Bo");
  assert.equal(waitingLabel([bo, me, cy], ME).text, "Needs you (+2)");
  assert.equal(waitingLabel([me, bo], ME).title, "Waiting on you: a\nWaiting on @Bo: b");
  // No viewer: everyone is "someone else".
  assert.equal(waitingLabel([me], 0).text, "Waiting on @Me");
});
