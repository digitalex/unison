// Pure helpers for optional Pacific time of day ("HH:MM") on daily and weekly
// recurring tasks (#417).

export const DEFAULT_TIME_OF_DAY = "00:00";

const WEEKDAY_LABELS = {
  mon: "Mon",
  tue: "Tue",
  wed: "Wed",
  thu: "Thu",
  fri: "Fri",
  sat: "Sat",
  sun: "Sun",
};

// pickerTimeOfDay returns the <input type="time"> value for a schedule:
// defaults to "00:00" when unset so users never see an empty "--:--" input.
export function pickerTimeOfDay(timeOfDay) {
  const clean = (timeOfDay || "").trim();
  return clean || DEFAULT_TIME_OF_DAY;
}

// normalizeTimeOfDayForSave normalizes "00:00" and empty values to "" on save,
// preserving midnight schedules without a redundant "at 00:00 PST" suffix.
export function normalizeTimeOfDayForSave(cadence, value) {
  if (cadence !== "daily" && cadence !== "weekly") return "";
  const clean = (value || "").trim();
  if (!clean || clean === DEFAULT_TIME_OF_DAY) return "";
  return clean;
}

// formatCadenceLabel formats a schedule's cadence chip, appending "at HH:MM PST"
// when a non-midnight Pacific time of day is set.
export function formatCadenceLabel(s) {
  if (s.cadence === "on_demand") return "On demand";
  if (s.cadence === "hourly") return "Hourly";
  let base = "Daily";
  if (s.cadence === "weekly") {
    const short = WEEKDAY_LABELS[s.weekday] || s.weekday || "";
    base = `Weekly on ${short}`;
  }
  const tod = normalizeTimeOfDayForSave(s.cadence, s.time_of_day);
  return tod ? `${base} at ${tod} PST` : base;
}
