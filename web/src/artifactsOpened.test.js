import test from "node:test";
import assert from "node:assert/strict";
import {
  artifactState,
  artifactVersion,
  isOpenedStorageEvent,
  markOpened,
  openedKey,
  readOpened,
  syncOpened,
  unopenedCount,
} from "./artifactsOpened.js";

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
    map: m,
  };
}

const art = (id, created_at, updated_at = created_at, by = 9) => ({ id, name: `a${id}.md`, created_at, updated_at, uploaded_by: by, updated_by: by });
const WS = "ws_1";
const ME = 7;
const state = (storage) => ({ ...readOpened(WS, ME, storage), self: ME });

test("nothing is unread before the list has loaded once", () => {
  const s = memStorage();
  assert.equal(unopenedCount([art(1, 100)], state(s)), 0);
});

test("the first load is a baseline: what exists then counts as read", () => {
  const s = memStorage();
  const list = [art(1, 100), art(2, 200, 250)];
  syncOpened(WS, ME, list, s);
  assert.equal(readOpened(WS, ME, s).since, 250);
  assert.equal(unopenedCount(list, state(s)), 0);
});

test("an artifact added later is new until opened", () => {
  const s = memStorage();
  syncOpened(WS, ME, [art(1, 100)], s);
  const added = art(2, 300);
  const list = [art(1, 100), added];
  syncOpened(WS, ME, list, s);
  assert.equal(artifactState(added, state(s)), "new");
  assert.equal(unopenedCount(list, state(s)), 1);
  markOpened(WS, ME, added, s);
  assert.equal(artifactState(added, state(s)), "");
  assert.equal(unopenedCount(list, state(s)), 0);
});

test("a new version (updated_at advancing) is unread again, as updated", () => {
  const s = memStorage();
  const v1 = art(1, 100);
  syncOpened(WS, ME, [], s);
  syncOpened(WS, ME, [v1], s);
  markOpened(WS, ME, v1, s);
  assert.equal(artifactState(v1, state(s)), "");
  const v2 = { ...v1, updated_at: 400, version: 2 };
  assert.equal(artifactState(v2, state(s)), "updated");
  markOpened(WS, ME, v2, s);
  assert.equal(artifactState(v2, state(s)), "");
  // A baseline artifact replaced later is "updated", not "new".
  const old = art(3, 50);
  const s2 = memStorage();
  syncOpened(WS, ME, [old], s2);
  assert.equal(artifactState({ ...old, updated_at: 500 }, state(s2)), "updated");
});

test("marks only move forward and write nothing when already seen", () => {
  const s = memStorage();
  syncOpened(WS, ME, [], s);
  const v2 = art(1, 100, 400);
  markOpened(WS, ME, v2, s);
  markOpened(WS, ME, { ...v2, updated_at: 300 }, s);
  assert.equal(readOpened(WS, ME, s).seen[1], 400);
  let writes = 0;
  const counting = { ...s, setItem: (k, v) => (writes++, s.setItem(k, v)) };
  markOpened(WS, ME, v2, counting);
  markOpened(WS, ME, art(2, 0), counting); // at or before the baseline: already read
  assert.equal(writes, 0);
});

test("your own uploads and replacements are not unread for you", () => {
  const s = memStorage();
  syncOpened(WS, ME, [], s);
  const mine = art(1, 100, 100, ME);
  assert.equal(artifactState(mine, state(s)), "");
  assert.equal(artifactState({ ...mine, updated_by: 9, updated_at: 200 }, state(s)), "new");
});

test("records are per workspace and per user, and deleted artifacts are forgotten", () => {
  const s = memStorage();
  syncOpened(WS, ME, [], s);
  const a = art(1, 100);
  const b = art(2, 100);
  syncOpened(WS, ME, [a, b], s);
  markOpened(WS, ME, a, s);
  markOpened(WS, ME, b, s);
  assert.equal(unopenedCount([a], { ...readOpened(WS, 8, s), self: 8 }), 0, "another user has no baseline yet");
  assert.equal(readOpened("ws_2", ME, s).since, null);
  syncOpened(WS, ME, [a], s);
  assert.deepEqual(Object.keys(readOpened(WS, ME, s).seen), ["1"]);
  assert.notEqual(openedKey(WS, ME), openedKey(WS, 8));
});

test("survives corrupt or missing storage", () => {
  const s = memStorage();
  s.setItem(openedKey(WS, ME), "{not json");
  assert.deepEqual(readOpened(WS, ME, s), { since: null, seen: {} });
  s.setItem(openedKey(WS, ME), JSON.stringify({ since: "x", seen: [1] }));
  assert.deepEqual(readOpened(WS, ME, s), { since: null, seen: {} });
  const full = { getItem: () => null, setItem: () => { throw new Error("quota"); } };
  assert.doesNotThrow(() => markOpened(WS, ME, art(1, 1), full));
  assert.doesNotThrow(() => syncOpened(WS, ME, [], full));
  assert.equal(readOpened(WS, ME, undefined).since, null);
});

test("another tab's write is picked up: it lands in shared storage under the watched key", () => {
  const s = memStorage();
  syncOpened(WS, ME, [], s);
  const a = art(1, 100);
  // Tab A sees it as new; tab B opens it.
  assert.equal(artifactState(a, state(s)), "new");
  markOpened(WS, ME, a, s);
  // Tab A refreshes on the storage event for its key, and only for its key.
  assert.equal(isOpenedStorageEvent({ key: openedKey(WS, ME) }, WS, ME), true);
  assert.equal(isOpenedStorageEvent({ key: null }, WS, ME), true);
  assert.equal(isOpenedStorageEvent({ key: openedKey(WS, 8) }, WS, ME), false);
  assert.equal(isOpenedStorageEvent({ key: "unison.chat.seen.ws_1" }, WS, ME), false);
  assert.equal(artifactState(a, state(s)), "");
});

test("artifactVersion uses updated_at, then created_at", () => {
  assert.equal(artifactVersion({ created_at: 5, updated_at: 9 }), 9);
  assert.equal(artifactVersion({ created_at: 5 }), 5);
  assert.equal(artifactVersion(null), 0);
});
