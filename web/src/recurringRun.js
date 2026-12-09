// Pure helpers for Recurring task inline "Run now" across all cadences.

export const SUPPORTED_CADENCES = ["hourly", "daily", "weekly", "on_demand"];

export function canRunInline(schedule) {
  return Boolean(schedule && schedule.id != null);
}

// triggerInlineRun invokes POST /schedules/:id/run for a single row while
// tracking per-row in-flight state and surfacing the result to onRan.
export async function triggerInlineRun({ schedule, isRunning, setRunning, run, onRan }) {
  if (!canRunInline(schedule) || isRunning) return null;
  setRunning(schedule.id);
  try {
    const result = await run("POST", `/schedules/${schedule.id}/run`);
    if (result) onRan(result);
    return result || null;
  } finally {
    setRunning((cur) => (cur === schedule.id ? null : cur));
  }
}
