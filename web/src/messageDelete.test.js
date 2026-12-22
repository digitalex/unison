import test from "node:test";
import assert from "node:assert/strict";
import { applyMessageDeleted, asTombstone, canDeleteMessage, deleteLocally } from "./messageDelete.js";

const root = { id: 1, author_id: 7, body: "Root", details: "log", reactions: [{ emoji: "👍", count: 1, by: [8] }], action_required: true, action_for: [8], done_by: [] };
const reply = { id: 2, author_id: 8, body: "Reply", parent_id: 1 };
const other = { id: 3, author_id: 7, body: "Other" };

test("a tombstone keeps its place and thread but loses what it said", () => {
  const t = asTombstone(root);
  assert.equal(t.id, 1);
  assert.equal(t.deleted, true);
  assert.equal(t.body, "");
  assert.equal(t.details, "");
  assert.deepEqual(t.reactions, []);
  assert.equal(t.action_required, false);
});

test("message.deleted tombstones in place or removes", () => {
  const list = [root, reply, other];
  const tomb = applyMessageDeleted(list, { id: 1, deleted: true, removed: false });
  assert.deepEqual(tomb.map((m) => m.id), [1, 2, 3]);
  assert.equal(tomb[0].deleted, true);
  assert.deepEqual(applyMessageDeleted(list, { id: 3, deleted: true, removed: true }).map((m) => m.id), [1, 2]);
  // An event from before #489 (no flags) removes, as it always did.
  assert.deepEqual(applyMessageDeleted(list, { id: 2 }).map((m) => m.id), [1, 3]);
  assert.equal(applyMessageDeleted(list, {}), list);
});

test("deleteLocally matches what the server does", () => {
  const list = [root, reply, other];
  const t = deleteLocally(list, 1);
  assert.deepEqual(t.map((m) => [m.id, Boolean(m.deleted)]), [[1, true], [2, false], [3, false]]);
  assert.deepEqual(deleteLocally(list, 3).map((m) => m.id), [1, 2]);
  // The last reply under a tombstone takes the tombstone with it.
  assert.deepEqual(deleteLocally(t, 2).map((m) => m.id), [3]);
  // A reply under a live root leaves the root.
  assert.deepEqual(deleteLocally(list, 2).map((m) => m.id), [1, 3]);
  assert.equal(deleteLocally(list, 99), list);
});

test("only your own posted, live messages can be deleted", () => {
  const me = { id: 7 };
  assert.equal(canDeleteMessage(root, me), true);
  assert.equal(canDeleteMessage(reply, me), false);
  assert.equal(canDeleteMessage({ ...root, pending: true }, me), false);
  assert.equal(canDeleteMessage({ ...root, id: "pending-1" }, me), false);
  assert.equal(canDeleteMessage(asTombstone(root), me), false);
  assert.equal(canDeleteMessage(root, null), false);
});
