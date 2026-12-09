import test from "node:test";
import assert from "node:assert/strict";
import { assignableParticipants } from "./participants.js";

const roster = [
  { id: 1, name: "Alex", emoji: "🦊" },
  { id: 2, name: "Quill", emoji: "🪶", revoked_at: 1733000000000 },
  { id: 3, name: "Ada", emoji: "🦉", revoked_at: 0 },
  { id: 4, name: "OldBot", emoji: "🤖", revoked_at: 1733000500000 },
];

test("assignableParticipants hides all revoked participants when creating a new item", () => {
  assert.deepEqual(
    assignableParticipants(roster).map((p) => p.id),
    [1, 3],
  );
  assert.deepEqual(
    assignableParticipants(roster, 0).map((p) => p.id),
    [1, 3],
  );
});

test("assignableParticipants keeps only the current revoked assignee in ItemDialog", () => {
  assert.deepEqual(
    assignableParticipants(roster, 2).map((p) => p.id),
    [1, 2, 3],
  );
  assert.deepEqual(
    assignableParticipants(roster, 1).map((p) => p.id),
    [1, 3],
  );
});
