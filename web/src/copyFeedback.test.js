import test from "node:test";
import assert from "node:assert/strict";
import { createCopyFeedback } from "./copyFeedback.js";

function fakeTimers() {
  const timers = new Map();
  let next = 1;
  return {
    setTimer(fn) {
      const id = next++;
      timers.set(id, fn);
      return id;
    },
    clearTimer(id) {
      timers.delete(id);
    },
    fireAll() {
      const fns = [...timers.values()];
      timers.clear();
      fns.forEach((fn) => fn());
    },
    get pending() {
      return timers.size;
    },
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

test("a successful copy shows copied, then clears after the feedback time", async () => {
  const t = fakeTimers();
  const states = [];
  const f = createCopyFeedback({ copy: async () => true, onChange: (v) => states.push(v), ...t });
  assert.equal(await f.copy("code"), true);
  assert.equal(f.copied, true);
  assert.equal(t.pending, 1);
  t.fireAll();
  assert.equal(f.copied, false);
  assert.deepEqual(states, [true, false]);
});

test("a failed copy shows nothing", async () => {
  const t = fakeTimers();
  const states = [];
  const f = createCopyFeedback({ copy: async () => false, onChange: (v) => states.push(v), ...t });
  assert.equal(await f.copy("code"), false);
  const g = createCopyFeedback({ copy: async () => Promise.reject(new Error("x")), onChange: (v) => states.push(v), ...t });
  assert.equal(await g.copy("code"), false);
  assert.deepEqual(states, []);
  assert.equal(t.pending, 0);
});

test("a copy that finishes after the text changed is dropped", async () => {
  const t = fakeTimers();
  const d = deferred();
  const states = [];
  const f = createCopyFeedback({ copy: () => d.promise, onChange: (v) => states.push(v), ...t });
  const pending = f.copy("old text");
  f.reset();
  d.resolve(true);
  assert.equal(await pending, false);
  assert.equal(f.copied, false);
  assert.deepEqual(states, []);
  assert.equal(t.pending, 0);
});

test("a copy that finishes after unmount touches no state", async () => {
  const t = fakeTimers();
  const d = deferred();
  const states = [];
  const f = createCopyFeedback({ copy: () => d.promise, onChange: (v) => states.push(v), ...t });
  const pending = f.copy("code");
  f.dispose();
  d.resolve(true);
  assert.equal(await pending, false);
  assert.deepEqual(states, []);
  assert.equal(await f.copy("again"), false, "a disposed controller copies nothing");
});

test("reset clears the copied state and its timer; dispose stops the timer", async () => {
  const t = fakeTimers();
  const states = [];
  const f = createCopyFeedback({ copy: async () => true, onChange: (v) => states.push(v), ...t });
  await f.copy("a");
  f.reset();
  assert.equal(f.copied, false);
  assert.equal(t.pending, 0);
  await f.copy("b");
  f.dispose();
  assert.equal(t.pending, 0);
  assert.deepEqual(states, [true, false, true]);
});

test("copying again restarts the feedback window", async () => {
  const t = fakeTimers();
  const f = createCopyFeedback({ copy: async () => true, ...t });
  await f.copy("a");
  await f.copy("a");
  assert.equal(t.pending, 1, "the first timer was replaced");
  t.fireAll();
  assert.equal(f.copied, false);
});
