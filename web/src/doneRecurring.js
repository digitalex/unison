// Pure helpers for partitioning completed backlog items into regular Done and
// grouped Done (recurring) runs for both List and Kanban views (#415).

function comparePriority(a, b) {
  const aDone = a.status === "done" ? 1 : 0;
  const bDone = b.status === "done" ? 1 : 0;
  if (aDone !== bDone) return aDone - bDone;
  if (aDone) return (b.closed_at || 0) - (a.closed_at || 0) || b.id - a.id;
  return (a.position || 0) - (b.position || 0) || a.id - b.id;
}

function compareNewest(a, b) {
  return (b.created_at || 0) - (a.created_at || 0) || b.id - a.id;
}

function compareOldest(a, b) {
  return (a.created_at || 0) - (b.created_at || 0) || a.id - b.id;
}

function compareUpdated(a, b) {
  return (b.updated_at || 0) - (a.updated_at || 0) || b.id - a.id;
}

function compareTitle(a, b) {
  const at = (a.title || "").toLowerCase();
  const bt = (b.title || "").toLowerCase();
  if (at !== bt) return at < bt ? -1 : 1;
  return (a.position || 0) - (b.position || 0) || a.id - b.id;
}

export function comparatorForBacklogSort(sortBy) {
  switch (sortBy) {
    case "newest":
      return compareNewest;
    case "oldest":
      return compareOldest;
    case "updated":
      return compareUpdated;
    case "title":
      return compareTitle;
    default:
      return comparePriority;
  }
}

// compareRunRecency orders repeated runs of the same recurring task newest-first
// by completion time (closed_at), tie-breaking by created_at and id.
export function compareRunRecency(a, b) {
  return (
    (b.closed_at || 0) - (a.closed_at || 0) ||
    (b.created_at || 0) - (a.created_at || 0) ||
    (b.id || 0) - (a.id || 0)
  );
}

// partitionDoneItems splits completed items into:
// - regularDone: non-recurring done items (!schedule_id), ordered by sortBy
// - recurringDone: all recurring done items (schedule_id > 0)
// - recurringGroups: grouped by schedule_id, each { scheduleId, latest, earlier },
//   with latest/earlier ordered by completion recency and groups ordered by sortBy on latest.
export function partitionDoneItems(doneItems = [], sortBy = "priority") {
  const cmp = comparatorForBacklogSort(sortBy);
  const regularDone = [];
  const recurringDone = [];
  const bySchedule = new Map();

  for (const it of doneItems) {
    const sid = Number(it.schedule_id || 0);
    if (sid > 0) {
      recurringDone.push(it);
      let list = bySchedule.get(sid);
      if (!list) {
        list = [];
        bySchedule.set(sid, list);
      }
      list.push(it);
    } else {
      regularDone.push(it);
    }
  }

  regularDone.sort(cmp);

  const recurringGroups = [];
  for (const [scheduleId, runs] of bySchedule.entries()) {
    const sortedRuns = [...runs].sort(compareRunRecency);
    recurringGroups.push({
      scheduleId,
      latest: sortedRuns[0],
      earlier: sortedRuns.slice(1),
    });
  }
  recurringGroups.sort((a, b) => cmp(a.latest, b.latest));

  return { regularDone, recurringDone, recurringGroups };
}

// isDoneRecurringDefaultExpanded is false unless the user is actively filtering
// (in which case matches inside collapsed groups surface automatically).
export function isDoneRecurringExpanded(expanded, isFiltering = false) {
  return isFiltering ? true : Boolean(expanded);
}
