// Deleting chat messages (#489). A message.deleted event says which message
// went and whether its row is gone (removed) or stays as a tombstone: a
// thread root its author deleted while it had replies, kept so the replies
// keep their thread. Events from before #489 carry neither flag and mean
// the message is gone.

// asTombstone strips what a deleted message said, did and collected.
export function asTombstone(m) {
  return { ...m, body: "", details: "", reactions: [], action_required: false, action_for: [], done_by: [], deleted: true };
}

// applyMessageDeleted applies a message.deleted event's data to a message
// list: the message becomes a tombstone in place, or leaves the list.
export function applyMessageDeleted(list, data) {
  if (!data?.id) return list;
  if (data.deleted && !data.removed) {
    return list.map((m) => (m.id === data.id ? asTombstone(m) : m));
  }
  return list.filter((m) => m.id !== data.id);
}

// deleteLocally shows a delete you just made before its events arrive, as
// the server will apply it: a root with replies becomes a tombstone, any
// other message goes, and a tombstone loses its row with its last reply.
// The events, when they come, change nothing more.
export function deleteLocally(list, id) {
  const target = list.find((m) => m.id === id);
  if (!target) return list;
  if (list.some((m) => m.parent_id === id)) {
    return applyMessageDeleted(list, { id, deleted: true, removed: false });
  }
  let next = list.filter((m) => m.id !== id);
  const root = target.parent_id && next.find((m) => m.id === target.parent_id);
  if (root?.deleted && !next.some((m) => m.parent_id === root.id)) {
    next = next.filter((m) => m.id !== root.id);
  }
  return next;
}

// canDeleteMessage: only your own messages, once posted, and not twice.
export function canDeleteMessage(m, me) {
  return Boolean(me && m && m.author_id === me.id && !m.pending && !m.deleted && typeof m.id === "number");
}
