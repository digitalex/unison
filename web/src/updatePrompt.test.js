import test from "node:test";
import assert from "node:assert/strict";
import { createVersionWatch } from "./updatePrompt.js";

test("the first version is the running build; the same version is no update", () => {
  const w = createVersionWatch();
  assert.equal(w.observe("v1"), false);
  assert.equal(w.observe("v1"), false);
  assert.deepEqual(w.getSnapshot(), { available: false, version: null });
});

test("a different version flags an update without reloading", () => {
  const w = createVersionWatch();
  let reloads = 0;
  const realWindow = globalThis.window;
  globalThis.window = { location: { reload: () => reloads++ } };
  try {
    w.observe("v1");
    assert.equal(w.observe("v2"), true);
    assert.deepEqual(w.getSnapshot(), { available: true, version: "v2" });
    assert.equal(reloads, 0);
  } finally {
    globalThis.window = realWindow;
  }
});

test("missing versions are ignored and set no baseline", () => {
  const w = createVersionWatch();
  assert.equal(w.observe(""), false);
  assert.equal(w.observe(undefined), false);
  w.observe("v1");
  assert.equal(w.observe(null), false);
  assert.equal(w.getSnapshot().available, false);
});

test("repeated signals for the same new version notify once (dedup)", () => {
  const w = createVersionWatch();
  let calls = 0;
  w.subscribe(() => calls++);
  w.observe("v1");
  w.observe("v2");
  w.observe("v2");
  w.observe("v2");
  assert.equal(calls, 1);
  const snap = w.getSnapshot();
  w.observe("v2");
  assert.equal(w.getSnapshot(), snap, "snapshot identity is stable for useSyncExternalStore");
  w.observe("v3");
  assert.equal(calls, 2);
  assert.equal(w.getSnapshot().version, "v3");
});

test("Later hides the prompt for the rest of the page session", () => {
  const w = createVersionWatch();
  let calls = 0;
  w.subscribe(() => calls++);
  w.observe("v1");
  w.observe("v2");
  w.dismiss();
  assert.equal(w.getSnapshot().available, false);
  assert.equal(calls, 2);
  assert.equal(w.observe("v2"), false);
  assert.equal(w.observe("v3"), false);
  assert.equal(w.getSnapshot().available, false);
  assert.equal(calls, 2);
});

test("unsubscribe stops notifications", () => {
  const w = createVersionWatch();
  let calls = 0;
  const off = w.subscribe(() => calls++);
  off();
  w.observe("v1");
  w.observe("v2");
  assert.equal(calls, 0);
});
