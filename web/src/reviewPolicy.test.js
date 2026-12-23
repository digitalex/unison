import { test } from "node:test";
import assert from "node:assert/strict";
import { REVIEW_POLICIES, reviewPolicyOf } from "./reviewPolicy.js";

test("review policy defaults to ship", () => {
  assert.equal(reviewPolicyOf({}), "ship");
  assert.equal(reviewPolicyOf({ review_policy: "" }), "ship");
  assert.equal(reviewPolicyOf({ review_policy: "ship" }), "ship");
  assert.equal(reviewPolicyOf({ review_policy: "review" }), "review");
});

test("both policies are offered, review first", () => {
  assert.deepEqual(
    REVIEW_POLICIES.map((p) => p.id),
    ["review", "ship"],
  );
});
