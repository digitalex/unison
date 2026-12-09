// Pure helpers for Routines sorting, on-demand detection, and /recurring -> /routines
// route normalization (#419).

const LEGACY_RECURRING_PATH = /^(\/w\/[^/]+)\/recurring\/?$/;

export function isOnDemand(schedule) {
  return schedule?.cadence === "on_demand" || !schedule?.next_due_at;
}

export function compareSchedules(a, b) {
  const aManual = isOnDemand(a) ? 1 : 0;
  const bManual = isOnDemand(b) ? 1 : 0;
  if (aManual !== bManual) return aManual - bManual;
  if (!aManual) {
    const dueDiff = (a.next_due_at || 0) - (b.next_due_at || 0);
    if (dueDiff !== 0) return dueDiff;
  }
  return (a.id || 0) - (b.id || 0);
}

export function sortSchedules(list) {
  if (!Array.isArray(list)) return [];
  return [...list].sort(compareSchedules);
}

// withSchedule returns list with sc added or replaced, keeping timed routines
// ordered by soonest next_due_at first and on-demand routines sorted after them.
export function withSchedule(list, sc) {
  return sortSchedules([...(list || []).filter((x) => x.id !== sc.id), sc]);
}

// normalizeRoutinesLocation rewrites legacy /w/:id/recurring(/) paths to
// /w/:id/routines while preserving query (?...) and hash (#...) intact.
export function normalizeRoutinesLocation(loc) {
  if (!loc || typeof loc.pathname !== "string") return null;
  const m = loc.pathname.match(LEGACY_RECURRING_PATH);
  if (!m) return null;
  const pathname = `${m[1]}/routines`;
  return {
    pathname,
    url: `${pathname}${loc.search || ""}${loc.hash || ""}`,
  };
}
