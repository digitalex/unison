// Feedback screen groups (#476): Open reports to triage, In progress ones
// (moved to the backlog, item still open) and Closed ones: resolved when
// their item closed, dismissed, or marked a duplicate.

export const CLOSED_STATUSES = ["resolved", "dismissed", "duplicate"];

// feedbackGroup is the screen group of a report: "open", "active" or "closed".
export function feedbackGroup(f) {
  if (f.status === "promoted") return "active";
  if (CLOSED_STATUSES.includes(f.status)) return "closed";
  return "open";
}

const GROUP_ORDER = { open: 0, active: 1, closed: 2 };

// sortTime is when a report entered its group, as store.ListFeedback orders
// them: created (open), moved (in progress) or last updated (closed).
function sortTime(f) {
  const group = feedbackGroup(f);
  if (group === "active") return f.promoted_at || f.created_at;
  if (group === "closed") return f.updated_at || f.created_at;
  return f.created_at;
}

// withFeedback returns list with f inserted or replaced in store.ListFeedback order.
export function withFeedback(list, f) {
  return [...list.filter((x) => x.id !== f.id), f].sort((a, b) => {
    const ga = GROUP_ORDER[feedbackGroup(a)];
    const gb = GROUP_ORDER[feedbackGroup(b)];
    if (ga !== gb) return ga - gb;
    return sortTime(b) - sortTime(a) || b.id - a.id;
  });
}

// groupFeedback splits a list into the screen's three groups, keeping order.
export function groupFeedback(list = []) {
  const out = { open: [], active: [], closed: [] };
  for (const f of list) out[feedbackGroup(f)].push(f);
  return out;
}

export const FEEDBACK_STATUS_LABELS = {
  open: "Open",
  promoted: "In progress",
  resolved: "Resolved",
  dismissed: "Dismissed",
  duplicate: "Duplicate",
};
