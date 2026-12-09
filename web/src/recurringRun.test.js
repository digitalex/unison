import test from "node:test";
import assert from "node:assert/strict";
import { SUPPORTED_CADENCES, canRunInline, triggerInlineRun } from "./recurringRun.js";

test("inline Run now is enabled for every cadence (hourly, daily, weekly, on_demand)", async () => {
  for (const [idx, cadence] of SUPPORTED_CADENCES.entries()) {
    const schedule = { id: idx + 1, title: `Task ${cadence}`, cadence };
    assert.equal(canRunInline(schedule), true);

    const calls = [];
    const runningHistory = [];
    let running = null;
    let ranResult = null;
    const setRunning = (v) => {
      running = typeof v === "function" ? v(running) : v;
      runningHistory.push(running);
    };

    const res = await triggerInlineRun({
      schedule,
      isRunning: running === schedule.id,
      setRunning,
      run: async (method, path) => {
        calls.push([method, path]);
        assert.equal(running, schedule.id, "running must equal schedule.id while in flight");
        return { item: { id: 100 + idx, number: 10 + idx }, added: idx % 2 === 0 };
      },
      onRan: (r) => {
        ranResult = r;
      },
    });

    assert.deepEqual(calls, [["POST", `/schedules/${schedule.id}/run`]]);
    assert.deepEqual(runningHistory, [schedule.id, null]);
    assert.deepEqual(ranResult, res);
    assert.equal(ranResult.added, idx % 2 === 0);
  }
});

test("triggerInlineRun ignores duplicate clicks while the same row is in flight", async () => {
  const schedule = { id: 7, title: "Daily check", cadence: "daily" };
  let calls = 0;
  const res = await triggerInlineRun({
    schedule,
    isRunning: true,
    setRunning: () => {},
    run: async () => {
      calls += 1;
      return { item: { id: 1 }, added: true };
    },
    onRan: () => {},
  });
  assert.equal(res, null);
  assert.equal(calls, 0);
});
