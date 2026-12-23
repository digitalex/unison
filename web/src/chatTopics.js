import { itemNum } from "./backlogFormat.js";

// parseTopicParam parses a ?topic= URL query value ("item-12" or "idea-7").
export function parseTopicParam(raw) {
  if (!raw || typeof raw !== "string") return null;
  const m = raw.trim().match(/^(item|idea)-(\d+)$/);
  if (!m) return null;
  const id = Number(m[2]);
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  return { kind: m[1], id, key: `${m[1]}-${id}` };
}

// topicKeyForMessage returns the canonical topic key ("item-<num>" or "idea-<id>")
// for a chat message, or null if the message is in general chat only.
export function topicKeyForMessage(m, itemNumberById) {
  if (!m) return null;
  if (m.item_id || m.item) {
    const num = m.item_number || m.item?.number || itemNumberById?.get(m.item_id) || m.item?.id || m.item_id;
    return num ? `item-${num}` : null;
  }
  if (m.idea_id || m.idea) {
    const id = m.idea?.id || m.idea_id;
    return id ? `idea-${id}` : null;
  }
  return null;
}

// effectiveTopicSeen returns the highest message ID considered read for a topic:
// reading general chat also covers messages shown there, while reading a topic
// only advances topicSeen[key].
export function effectiveTopicSeen(generalSeenId, topicSeen, key) {
  return Math.max(generalSeenId || 0, (topicSeen && topicSeen[key]) || 0);
}

// computeChatUnreadSummary computes unread counts across general chat and topics.
// A message from someone else is unread if it is newer than generalSeenId AND
// (when it belongs to a topic) newer than that topic's read marker.
export function computeChatUnreadSummary({ messages = [], generalSeenId = 0, topicSeen = {}, meId = null, items = [] }) {
  const itemNumberById = new Map(items.map((it) => [it.id, itemNum(it)]));
  let totalUnread = 0;
  let generalUnread = 0;
  for (const m of messages) {
    if (m.author_id === meId) continue;
    if (m.id <= generalSeenId) continue;
    const key = topicKeyForMessage(m, itemNumberById);
    if (key && m.id <= (topicSeen[key] || 0)) continue;
    totalUnread += 1;
    if (!key) generalUnread += 1;
  }
  return { totalUnread, generalUnread };
}

// buildChatTopics builds the sidebar topic lists for items and ideas:
// - Includes open ideas and non-done items that have at least one message.
// - Always includes activeTopicKey (if it matches a known item or idea), even
//   when it has no messages yet, is closed/promoted, or falls past the cap.
// - Orders each kind by most recent message (latestAt DESC, latestId DESC).
// - Caps each kind at cap (default 5), returning visible, hiddenCount, and all.
export function buildChatTopics({
  items = [],
  ideas = [],
  messages = [],
  activeTopicKey = null,
  generalSeenId = 0,
  topicSeen = {},
  meId = null,
  cap = 5,
}) {
  const itemNumberById = new Map(items.map((it) => [it.id, itemNum(it)]));
  const stats = new Map(); // key -> { count, latestId, latestAt, unread }

  for (const m of messages) {
    const key = topicKeyForMessage(m, itemNumberById);
    if (!key) continue;
    let st = stats.get(key);
    if (!st) {
      st = { count: 0, latestId: 0, latestAt: 0, unread: 0 };
      stats.set(key, st);
    }
    st.count += 1;
    if (m.created_at > st.latestAt || (m.created_at === st.latestAt && m.id > st.latestId)) {
      st.latestAt = m.created_at;
      st.latestId = m.id;
    }
    const seen = effectiveTopicSeen(generalSeenId, topicSeen, key);
    if (m.author_id !== meId && m.id > seen) {
      st.unread += 1;
    }
  }

  const byRecent = (a, b) => b.latestAt - a.latestAt || b.latestId - a.latestId || a.id - b.id;

  const allItems = [];
  for (const it of items) {
    const num = itemNum(it);
    const key = `item-${num}`;
    const st = stats.get(key);
    const isActive = key === activeTopicKey;
    const eligible = it.status !== "done" && (st?.count > 0 || (it.message_count || 0) > 0);
    if (!eligible && !isActive) continue;
    allItems.push({
      key,
      kind: "item",
      id: num,
      realId: it.id,
      title: it.title,
      status: it.status,
      messageCount: Math.max(st?.count || 0, it.message_count || 0),
      latestId: st?.latestId || 0,
      latestAt: st?.latestAt || it.created_at || 0,
      unreadCount: st?.unread || 0,
    });
  }
  allItems.sort(byRecent);

  const allIdeas = [];
  for (const d of ideas) {
    const key = `idea-${d.id}`;
    const st = stats.get(key);
    const isActive = key === activeTopicKey;
    const eligible = d.status === "open" && st?.count > 0;
    if (!eligible && !isActive) continue;
    allIdeas.push({
      key,
      kind: "idea",
      id: d.id,
      realId: d.id,
      title: d.title,
      status: d.status,
      messageCount: st?.count || 0,
      latestId: st?.latestId || 0,
      latestAt: st?.latestAt || d.created_at || 0,
      unreadCount: st?.unread || 0,
    });
  }
  allIdeas.sort(byRecent);

  const capList = (list) => {
    if (list.length <= cap) {
      return { visible: list, hiddenCount: 0, all: list };
    }
    const visible = list.slice(0, cap);
    if (activeTopicKey && !visible.some((t) => t.key === activeTopicKey)) {
      const active = list.find((t) => t.key === activeTopicKey);
      if (active) visible.push(active);
    }
    return { visible, hiddenCount: list.length - visible.length, all: list };
  };

  const itemTopics = capList(allItems);
  const ideaTopics = capList(allIdeas);
  const byKey = new Map();
  for (const t of allItems) byKey.set(t.key, t);
  for (const t of allIdeas) byKey.set(t.key, t);

  return { itemTopics, ideaTopics, byKey };
}
