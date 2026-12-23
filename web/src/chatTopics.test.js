import test from "node:test";
import assert from "node:assert/strict";
import { buildChatTopics, computeChatUnreadSummary, parseTopicParam, topicKeyForMessage } from "./chatTopics.js";

test("parseTopicParam parses item and idea topic keys and rejects invalid input", () => {
  assert.deepEqual(parseTopicParam("item-12"), { kind: "item", id: 12, key: "item-12" });
  assert.deepEqual(parseTopicParam("idea-7"), { kind: "idea", id: 7, key: "idea-7" });
  assert.equal(parseTopicParam(""), null);
  assert.equal(parseTopicParam("item-0"), null);
  assert.equal(parseTopicParam("item-abc"), null);
  assert.equal(parseTopicParam("other-1"), null);
});

test("topicKeyForMessage resolves item numbers and idea IDs", () => {
  const numMap = new Map([[101, 12]]);
  assert.equal(topicKeyForMessage({ id: 1, item_id: 101, item_number: 12 }, numMap), "item-12");
  assert.equal(topicKeyForMessage({ id: 2, item_id: 101 }, numMap), "item-12");
  assert.equal(topicKeyForMessage({ id: 3, idea_id: 7 }, numMap), "idea-7");
  assert.equal(topicKeyForMessage({ id: 4, item_id: 101, idea_id: 7 }, numMap), "item-12");
  assert.equal(topicKeyForMessage({ id: 5 }, numMap), null);
});

test("buildChatTopics filters to active items/ideas with messages, orders by recency, caps, and keeps active topic", () => {
  const items = [
    { id: 1, number: 1, title: "Done item", status: "done", created_at: 10 },
    { id: 2, number: 2, title: "Empty item", status: "open", created_at: 20 },
    { id: 3, number: 3, title: "Oldest active", status: "open", created_at: 30 },
    { id: 4, number: 4, title: "Second active", status: "in_progress", created_at: 40 },
    { id: 5, number: 5, title: "Newest active", status: "open", created_at: 50 },
  ];
  const ideas = [
    { id: 10, title: "Promoted idea", status: "promoted", created_at: 10 },
    { id: 11, title: "Empty idea", status: "open", created_at: 20 },
    { id: 12, title: "Active idea", status: "open", created_at: 30 },
  ];
  const messages = [
    { id: 1, author_id: 2, item_id: 1, item_number: 1, created_at: 500 },
    { id: 2, author_id: 2, item_id: 3, item_number: 3, created_at: 100 },
    { id: 3, author_id: 2, item_id: 4, item_number: 4, created_at: 200 },
    { id: 4, author_id: 2, item_id: 5, item_number: 5, created_at: 300 },
    { id: 5, author_id: 2, idea_id: 10, created_at: 400 },
    { id: 6, author_id: 2, idea_id: 12, created_at: 250 },
  ];

  // Cap of 2: item-5 and item-4 visible, item-3 hidden.
  const res = buildChatTopics({ items, ideas, messages, generalSeenId: 0, topicSeen: {}, meId: 1, cap: 2 });
  assert.deepEqual(
    res.itemTopics.visible.map((t) => t.key),
    ["item-5", "item-4"],
  );
  assert.equal(res.itemTopics.hiddenCount, 1);
  assert.deepEqual(
    res.ideaTopics.visible.map((t) => t.key),
    ["idea-12"],
  );
  assert.equal(res.ideaTopics.hiddenCount, 0);

  // When item-3 (past the cap) is active, it is always included in visible.
  const withActive = buildChatTopics({
    items,
    ideas,
    messages,
    activeTopicKey: "item-3",
    generalSeenId: 0,
    topicSeen: {},
    meId: 1,
    cap: 2,
  });
  assert.deepEqual(
    withActive.itemTopics.visible.map((t) => t.key),
    ["item-5", "item-4", "item-3"],
  );
  assert.equal(withActive.itemTopics.hiddenCount, 0);
});

test("per-topic unread clears one topic without marking general chat read", () => {
  const items = [{ id: 1, number: 1, title: "Item 1", status: "open" }];
  const ideas = [{ id: 7, title: "Idea 7", status: "open" }];
  const messages = [
    { id: 10, author_id: 2, body: "General msg", created_at: 100 },
    { id: 11, author_id: 2, idea_id: 7, body: "Idea msg", created_at: 200 },
    { id: 12, author_id: 1, idea_id: 7, body: "My own reply", created_at: 210 },
    { id: 13, author_id: 2, item_id: 1, item_number: 1, body: "Item msg", created_at: 300 },
  ];

  // Initially all 3 messages from others are unread.
  const before = computeChatUnreadSummary({ messages, generalSeenId: 0, topicSeen: {}, meId: 1, items });
  assert.equal(before.totalUnread, 3);
  assert.equal(before.generalUnread, 1);

  // Reading idea-7 up to 12 clears idea-7's dot, leaves general chat & item-1 unread.
  const topicSeen = { "idea-7": 12 };
  const topicsAfter = buildChatTopics({ items, ideas, messages, generalSeenId: 0, topicSeen, meId: 1 });
  assert.equal(topicsAfter.byKey.get("idea-7").unreadCount, 0);
  assert.equal(topicsAfter.byKey.get("item-1").unreadCount, 1);

  const afterTopicRead = computeChatUnreadSummary({ messages, generalSeenId: 0, topicSeen, meId: 1, items });
  assert.equal(afterTopicRead.totalUnread, 2);
  assert.equal(afterTopicRead.generalUnread, 1);

  // Reading general chat up to 13 clears everything.
  const afterGeneralRead = computeChatUnreadSummary({ messages, generalSeenId: 13, topicSeen, meId: 1, items });
  assert.equal(afterGeneralRead.totalUnread, 0);
  assert.equal(afterGeneralRead.generalUnread, 0);
});
