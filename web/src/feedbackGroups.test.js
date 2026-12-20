import { test } from "node:test";
import assert from "node:assert/strict";
import { feedbackGroup, groupFeedback, withFeedback } from "./feedbackGroups.js";

test("feedbackGroup: promoted is in progress; resolved, dismissed and duplicate are closed", () => {
  assert.equal(feedbackGroup({ status: "open" }), "open");
  assert.equal(feedbackGroup({ status: "promoted" }), "active");
  for (const status of ["resolved", "dismissed", "duplicate"]) assert.equal(feedbackGroup({ status }), "closed");
});

test("withFeedback keeps ListFeedback order: open, in progress, closed most recently first", () => {
  let list = [];
  list = withFeedback(list, { id: 1, status: "resolved", created_at: 1, updated_at: 50 });
  list = withFeedback(list, { id: 2, status: "open", created_at: 5, updated_at: 5 });
  list = withFeedback(list, { id: 3, status: "duplicate", created_at: 2, updated_at: 60 });
  list = withFeedback(list, { id: 4, status: "promoted", created_at: 3, promoted_at: 40, updated_at: 40 });
  list = withFeedback(list, { id: 5, status: "open", created_at: 9, updated_at: 9 });
  assert.deepEqual(list.map((f) => f.id), [5, 2, 4, 3, 1]);
  // Resolving moves a report from In progress to the top of Closed.
  list = withFeedback(list, { id: 4, status: "resolved", created_at: 3, promoted_at: 40, updated_at: 70 });
  assert.deepEqual(list.map((f) => f.id), [5, 2, 4, 3, 1]);
  const groups = groupFeedback(list);
  assert.deepEqual([groups.open, groups.active, groups.closed].map((g) => g.map((f) => f.id)), [[5, 2], [], [4, 3, 1]]);
});
