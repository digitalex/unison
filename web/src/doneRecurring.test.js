import test from "node:test";
import assert from "node:assert/strict";
import { isDoneRecurringExpanded, partitionDoneItems } from "./doneRecurring.js";

const sampleDone = [
  { id: 1, title: "Ship auth", status: "done", closed_at: 3000, created_at: 1000, updated_at: 3000 },
  { id: 2, title: "Daily triage", status: "done", schedule_id: 10, closed_at: 2000, created_at: 1100, updated_at: 2000 },
  { id: 3, title: "Daily triage", status: "done", schedule_id: 10, closed_at: 5000, created_at: 4000, updated_at: 5000 },
  { id: 4, title: "Daily triage", status: "done", schedule_id: 10, closed_at: 2000, created_at: 1200, updated_at: 2000 },
  { id: 5, title: "Weekly audit", status: "done", schedule_id: 20, closed_at: 4000, created_at: 3000, updated_at: 4000 },
  { id: 6, title: "Fix CSS", status: "done", closed_at: 6000, created_at: 5000, updated_at: 6000 },
];

test("partitionDoneItems separates regular Done from Done (recurring) and groups by schedule_id", () => {
  const { regularDone, recurringDone, recurringGroups } = partitionDoneItems(sampleDone, "priority");

  assert.deepEqual(
    regularDone.map((i) => i.id),
    [6, 1],
  );
  assert.equal(recurringDone.length, 4);
  assert.equal(recurringGroups.length, 2);

  // Schedule 10 has latest run #3 (closed_at 5000) and 2 earlier runs (#4 then #2 by created_at tie-break).
  assert.equal(recurringGroups[0].scheduleId, 10);
  assert.equal(recurringGroups[0].latest.id, 3);
  assert.deepEqual(
    recurringGroups[0].earlier.map((i) => i.id),
    [4, 2],
  );

  // Schedule 20 is a single-run recurring item: standalone with earlier = [] (no disclosure toggle).
  assert.equal(recurringGroups[1].scheduleId, 20);
  assert.equal(recurringGroups[1].latest.id, 5);
  assert.deepEqual(recurringGroups[1].earlier, []);
});

test("partitionDoneItems omits recurringGroups when no recurring done items exist", () => {
  const onlyRegular = sampleDone.filter((i) => !i.schedule_id);
  const { regularDone, recurringDone, recurringGroups } = partitionDoneItems(onlyRegular, "priority");
  assert.equal(regularDone.length, 2);
  assert.equal(recurringDone.length, 0);
  assert.equal(recurringGroups.length, 0);
});

test("partitionDoneItems preserves sort modes across both regular Done and Done (recurring)", () => {
  const byTitle = partitionDoneItems(sampleDone, "title");
  assert.deepEqual(
    byTitle.regularDone.map((i) => i.title),
    ["Fix CSS", "Ship auth"],
  );
  assert.deepEqual(
    byTitle.recurringGroups.map((g) => g.latest.title),
    ["Daily triage", "Weekly audit"],
  );

  const byOldest = partitionDoneItems(sampleDone, "oldest");
  assert.deepEqual(
    byOldest.regularDone.map((i) => i.id),
    [1, 6],
  );
  assert.deepEqual(
    byOldest.recurringGroups.map((g) => g.scheduleId),
    [20, 10],
  );
});

test("isDoneRecurringExpanded defaults collapsed unless expanded or filtering", () => {
  assert.equal(isDoneRecurringExpanded(false, false), false);
  assert.equal(isDoneRecurringExpanded(true, false), true);
  assert.equal(isDoneRecurringExpanded(false, true), true);
});
