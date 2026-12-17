import { test } from "node:test";
import assert from "node:assert/strict";
import { ApiError, replaceErrorMessage } from "./api.js";

test("a 412 on Replace says someone else changed the artifact", () => {
  const msg = replaceErrorMessage(new ApiError(412, "precondition failed: …"), "doc.md");
  assert.match(msg, /Someone changed "doc\.md"/);
  assert.match(msg, /not replaced/);
});

test("other Replace errors keep the server's message", () => {
  assert.equal(replaceErrorMessage(new ApiError(413, "too large"), "doc.md"), "too large");
});
