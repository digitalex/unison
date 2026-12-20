// "Needs me" (#478): which backlog items wait on the person looking, and
// what the waiting chip says. The same rule as store.ItemsNeedingYou: an
// item needs me when it is not done and is assigned to me or has an open
// TODO for me that I haven't snoozed. A snoozed TODO stops counting for its
// assignee until the snooze ends, but still shows as a blocker to everyone
// else.

const isOpenItemTodo = (td) => td.kind !== "section_item" && td.status === "open" && Boolean(td.item_id);
const isSnoozed = (td, now) => Boolean(td.snoozed_until && td.snoozed_until > now);

// waitingByItem maps item id to the open TODOs it shows as waiting on, for
// viewer meId at time now: everyone's, less the viewer's own snoozed ones.
export function waitingByItem(todos = [], meId = 0, now = Date.now()) {
  const map = new Map();
  for (const td of todos) {
    if (!isOpenItemTodo(td)) continue;
    if (meId && td.assignee_id === meId && isSnoozed(td, now)) continue;
    const list = map.get(td.item_id);
    if (list) list.push(td);
    else map.set(td.item_id, [td]);
  }
  return map;
}

// needsMe reports whether item waits on meId, given waitingByItem's map.
export function needsMe(item, waiting, meId) {
  if (!meId || !item || item.status === "done") return false;
  if (item.assignee_id === meId) return true;
  return (waiting.get(item.id) || []).some((td) => td.assignee_id === meId);
}

// filterNeedsMe keeps the items that need meId, in order.
export function filterNeedsMe(items = [], waiting, meId) {
  return items.filter((it) => needsMe(it, waiting, meId));
}

// nextSnoozeEnd is the earliest time after now at which one of meId's
// snoozed TODOs wakes (and the view changes), or 0 if none does.
export function nextSnoozeEnd(todos = [], meId = 0, now = Date.now()) {
  let next = 0;
  for (const td of todos) {
    if (!isOpenItemTodo(td) || td.assignee_id !== meId || !isSnoozed(td, now)) continue;
    if (!next || td.snoozed_until < next) next = td.snoozed_until;
  }
  return next;
}

// waitingLabel is the chip for an item's waiting TODOs: { mine, text, title }.
// mine is true when the viewer is among the people waited on; the text then
// leads with "Needs you". nameOf(td) gives a TODO assignee's name.
export function waitingLabel(todos = [], meId = 0, nameOf = (td) => td.assignee_name) {
  const mine = Boolean(meId) && todos.some((td) => td.assignee_id === meId);
  const others = Array.from(new Set(todos.filter((td) => td.assignee_id !== meId || !meId).map(nameOf)));
  const title = todos.map((td) => `Waiting on ${td.assignee_id === meId && meId ? "you" : `@${nameOf(td)}`}: ${td.title}`).join("\n");
  if (!mine) return { mine, text: `Waiting on @${others.join(", @")}`, title };
  if (others.length === 0) return { mine, text: "Needs you", title };
  if (others.length === 1) return { mine, text: `Needs you · @${others[0]}`, title };
  return { mine, text: `Needs you (+${others.length})`, title };
}
