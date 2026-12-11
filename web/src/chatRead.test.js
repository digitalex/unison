import test from "node:test";
import assert from "node:assert/strict";
import { rememberSeen, seenKey, storedSeen } from "./chatRead.js";

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), map: m };
}

test("storedSeen reads the per-workspace marker, 0 when missing or unreadable", () => {
  const s = memoryStorage();
  assert.equal(storedSeen("ws_a", s), 0);
  s.setItem(seenKey("ws_a"), "41");
  assert.equal(storedSeen("ws_a", s), 41);
  assert.equal(storedSeen("ws_b", s), 0);
  const throwing = { getItem() { throw new Error("denied"); } };
  assert.equal(storedSeen("ws_a", throwing), 0);
});

test("rememberSeen persists a further marker (e.g. GET /read's up_to) and never moves it back", () => {
  const s = memoryStorage();
  rememberSeen("ws_a", 50, s);
  assert.equal(s.getItem("unison.chat.seen.ws_a"), "50");
  rememberSeen("ws_a", 30, s);
  assert.equal(s.getItem("unison.chat.seen.ws_a"), "50");
  rememberSeen("ws_a", 0, s);
  assert.equal(s.getItem("unison.chat.seen.ws_a"), "50");
  rememberSeen("ws_b", 7, s);
  assert.equal(s.getItem("unison.chat.seen.ws_b"), "7");
  assert.equal(s.getItem("unison.chat.seen.ws_a"), "50");
});

test("rememberSeen ignores storage that refuses writes", () => {
  const refusing = { getItem: () => null, setItem() { throw new Error("quota"); } };
  assert.doesNotThrow(() => rememberSeen("ws_a", 5, refusing));
});
