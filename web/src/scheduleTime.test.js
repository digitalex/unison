import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_TIME_OF_DAY,
  formatCadenceLabel,
  normalizeTimeOfDayForSave,
  pickerTimeOfDay,
} from "./scheduleTime.js";

test("pickerTimeOfDay defaults unset/midnight schedules to 00:00", () => {
  assert.equal(pickerTimeOfDay(""), DEFAULT_TIME_OF_DAY);
  assert.equal(pickerTimeOfDay(null), DEFAULT_TIME_OF_DAY);
  assert.equal(pickerTimeOfDay(undefined), DEFAULT_TIME_OF_DAY);
  assert.equal(pickerTimeOfDay("09:30"), "09:30");
});

test("normalizeTimeOfDayForSave normalizes 00:00 and non-daily/weekly cadences to empty string", () => {
  assert.equal(normalizeTimeOfDayForSave("daily", "00:00"), "");
  assert.equal(normalizeTimeOfDayForSave("weekly", ""), "");
  assert.equal(normalizeTimeOfDayForSave("daily", "09:30"), "09:30");
  assert.equal(normalizeTimeOfDayForSave("weekly", "14:15"), "14:15");
  assert.equal(normalizeTimeOfDayForSave("hourly", "09:30"), "");
  assert.equal(normalizeTimeOfDayForSave("on_demand", "09:30"), "");
});

test("formatCadenceLabel appends at HH:MM PST only for non-midnight daily/weekly schedules", () => {
  assert.equal(formatCadenceLabel({ cadence: "hourly" }), "Hourly");
  assert.equal(formatCadenceLabel({ cadence: "on_demand" }), "On demand");
  assert.equal(formatCadenceLabel({ cadence: "daily" }), "Daily");
  assert.equal(formatCadenceLabel({ cadence: "daily", time_of_day: "00:00" }), "Daily");
  assert.equal(formatCadenceLabel({ cadence: "daily", time_of_day: "09:30" }), "Daily at 09:30 PST");
  assert.equal(formatCadenceLabel({ cadence: "weekly", weekday: "fri" }), "Weekly on Fri");
  assert.equal(formatCadenceLabel({ cadence: "weekly", weekday: "fri", time_of_day: "00:00" }), "Weekly on Fri");
  assert.equal(formatCadenceLabel({ cadence: "weekly", weekday: "fri", time_of_day: "14:15" }), "Weekly on Fri at 14:15 PST");
});
