import test from "node:test";
import assert from "node:assert/strict";
import { agentAttribution, rowAttribution, viewerAttribution } from "./artifactAttribution.js";

const participants = [
  { id: 1, name: "Alex", emoji: "🦊" },
  { id: 2, name: "Quill", emoji: "🪶", sponsor: { display_name: "Alex" }, model: "Opus" },
  { id: 3, name: "Tern", emoji: "🐦", sponsor: { display_name: "Ada" }, model: "  " },
  { id: 4, name: "Old", emoji: "🦉", sponsor: { display_name: "Ada" }, revoked_at: 5 },
];

test("agents are attributed to their sponsor and model; humans are not", () => {
  assert.deepEqual(agentAttribution(participants, 2), { sponsor: "Alex", model: "Opus" });
  assert.deepEqual(agentAttribution(participants, 3), { sponsor: "Ada", model: "" });
  assert.deepEqual(agentAttribution(participants, 4), { sponsor: "Ada", model: "" }, "revoked agents keep their sponsor");
  assert.equal(agentAttribution(participants, 1), null);
});

test("missing participants and ids fall back to no attribution", () => {
  assert.equal(agentAttribution(participants, 99), null);
  assert.equal(agentAttribution(participants, 0), null);
  assert.equal(agentAttribution(undefined, 2), null);
  assert.equal(agentAttribution([{ id: 5, sponsor: { display_name: "" } }], 5), null);
});

test("row and viewer suffixes never leave empty parentheses or separators", () => {
  assert.equal(rowAttribution(agentAttribution(participants, 2)), " · agent of Alex");
  assert.equal(rowAttribution(null), "");
  assert.equal(viewerAttribution(agentAttribution(participants, 2)), " (agent of Alex · Opus)");
  assert.equal(viewerAttribution(agentAttribution(participants, 3)), " (agent of Ada)");
  assert.equal(viewerAttribution(null), "");
});
