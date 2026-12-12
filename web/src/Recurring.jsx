import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Play, Plus, Repeat, Trash2 } from "lucide-react";
import { itemNum, submitOnModEnter } from "./backlogFormat.js";
import { itemLink, readIntParam, scheduleHref, withSearchParam } from "./nav.js";
import { MentionTextarea } from "./mentions.jsx";
import { triggerInlineRun } from "./recurringRun.js";
import { isOnDemand, sortSchedules, withSchedule } from "./routines.js";
import { useKeyShortcut } from "./shortcuts.jsx";
import Button from "./ui/Button.jsx";
import CopyLinkButton from "./ui/CopyLinkButton.jsx";
import Dialog from "./ui/Dialog.jsx";
import Field from "./ui/Field.jsx";
import { Input, Select } from "./ui/Input.jsx";
import ScreenHead from "./ui/ScreenHead.jsx";

// Routines (#113, #120, #419): a top-level screen listing repeatable tasks that
// add a backlog item at the top of the queue every hour (#295), every day,
// every week on a given day, or manually on demand (#419). Clicking a row opens
// the routine to edit, run now, or delete it.

const WEEKDAYS = [
  ["mon", "Monday"],
  ["tue", "Tuesday"],
  ["wed", "Wednesday"],
  ["thu", "Thursday"],
  ["fri", "Friday"],
  ["sat", "Saturday"],
  ["sun", "Sunday"],
];

// cadenceLabel is "Hourly", "Daily", "Weekly on Mon", or "On demand".
export function cadenceLabel(s) {
  if (s.cadence === "on_demand") return "On demand";
  if (s.cadence === "hourly") return "Hourly";
  if (s.cadence !== "weekly") return "Daily";
  const day = WEEKDAYS.find(([id]) => id === s.weekday);
  return `Weekly on ${day ? day[1].slice(0, 3) : s.weekday}`;
}

function nextRun(ms) {
  return new Date(ms).toLocaleString([], { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
}

// nextLabel is when a timed routine runs next: "next at 3:00 PM" for an hourly
// one, "next Tue, Nov 10, 12:00 AM" for daily/weekly, or "" for on-demand.
export function nextLabel(s) {
  if (isOnDemand(s)) return "";
  if (s.cadence === "hourly") return `next at ${new Date(s.next_due_at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`;
  return `next ${nextRun(s.next_due_at)}`;
}

// RecurringMarker marks a backlog item that a routine added.
export function RecurringMarker({ item }) {
  if (!item.schedule_id) return null;
  return (
    <span className="recurring-marker" title="Added by a routine" aria-label="Routine">
      <Repeat aria-hidden="true" />
    </span>
  );
}

function scheduleFromURL() {
  if (typeof window === "undefined") return null;
  return readIntParam(window.location.search, "schedule");
}

export default function Recurring({ workspaceId, schedules, schedulesLoaded = true, setSchedules, call, onError, head, error }) {
  const [editing, setEditingState] = useState(scheduleFromURL); // A schedule id, or "new".
  const seenSchedule = useRef(null);
  const setEditing = useCallback((next) => {
    setEditingState(next);
    if (typeof window !== "undefined") {
      window.history.replaceState(null, "", withSearchParam(window.location.href, "schedule", next));
    }
  }, []);
  useEffect(() => {
    const onPop = () => setEditingState(scheduleFromURL());
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useKeyShortcut(
    (e) => !e.shiftKey && (e.key === "c" || e.key === "C"),
    () => setEditing("new"),
  );
  const [ran, setRan] = useState(null); // Last Run now result: { item, added }.
  const [running, setRunning] = useState(null); // Schedule id currently running inline.
  // Routines you added that the server hasn't confirmed yet (#144): shown at
  // once, at the bottom, until the response arrives or the call fails.
  const [adding, setAdding] = useState([]);
  const orderedSchedules = useMemo(() => sortSchedules(schedules), [schedules]);
  const run = (method, suffix, payload) => call(method, suffix, payload).catch((e) => onError(e.message));
  const runInline = (e, s) => {
    e.stopPropagation();
    return triggerInlineRun({
      schedule: s,
      isRunning: running === s.id,
      setRunning,
      run,
      onRan: setRan,
    });
  };
  // Saves apply their response at once rather than waiting for the event.
  const add = async (payload) => {
    const temp = { ...payload, id: `pending-${Date.now()}` };
    setAdding((list) => [...list, temp]);
    const sc = await run("POST", "/schedules", payload);
    if (sc) setSchedules((list) => withSchedule(list, sc));
    setAdding((list) => list.filter((x) => x !== temp));
  };
  const saved = (sc) => setSchedules((list) => withSchedule(list, sc));
  const removed = (id) => setSchedules((list) => list.filter((x) => x.id !== id));
  const activeSchedule = editing && editing !== "new" ? orderedSchedules.find((s) => s.id === editing) : null;

  useEffect(() => {
    if (editing === null || editing === "new" || activeSchedule) {
      seenSchedule.current = activeSchedule ? editing : null;
      return;
    }
    if (seenSchedule.current === editing || schedulesLoaded || schedules.length > 0) setEditing(null);
  }, [editing, activeSchedule, schedulesLoaded, schedules.length, setEditing]);

  useEffect(() => {
    if (!ran) return;
    const t = setTimeout(() => setRan(null), 6000);
    return () => clearTimeout(t);
  }, [ran]);

  return (
    <section className="screen" aria-label="Routines">
      <ScreenHead title="Routines">
        {head}
        <Button variant="primary" size="small" onClick={() => setEditing("new")} aria-haspopup="dialog" aria-label="New routine">
          <Plus aria-hidden="true" />
          <span className="label">New routine</span>
        </Button>
      </ScreenHead>
      {error}
      <div className="screen-body">
        {ran && (
          <p role="status" className="error-bar notice-bar">
            <span>
              {ran.added ? (
                <>
                  Added <a {...itemLink(itemNum(ran.item))}>#{itemNum(ran.item)}</a> to the top of the backlog.
                </>
              ) : (
                <>
                  <a {...itemLink(itemNum(ran.item))}>#{itemNum(ran.item)}</a> from this routine is still open, so the run was noted on it.
                </>
              )}
            </span>
            <Button variant="ghost" onClick={() => setRan(null)}>
              dismiss
            </Button>
          </p>
        )}
        {orderedSchedules.length === 0 && adding.length === 0 ? (
          <p className="recurring-empty">No routines yet.</p>
        ) : (
          <div className="recurring-list">
            {orderedSchedules.map((s) => {
              const next = nextLabel(s);
              return (
                <div key={s.id} className="item recurring">
                  <div
                    className="row"
                    onClick={(e) => {
                      e.currentTarget.querySelector(".row-title").focus();
                      setEditing(s.id);
                    }}
                  >
                    <span className="recurring-marker" aria-hidden="true">
                      <Repeat />
                    </span>
                    <button type="button" className="row-title" aria-haspopup="dialog">
                      {s.title}
                    </button>
                    <span className="chip">{cadenceLabel(s)}</span>
                    {next && (
                      <span className="meta" title={new Date(s.next_due_at).toLocaleString()}>
                        {next}
                      </span>
                    )}
                    <Button
                      type="button"
                      variant="ghost"
                      size="small"
                      className="recurring-run-now"
                      disabled={running === s.id}
                      onClick={(e) => runInline(e, s)}
                      aria-label={`Run ${s.title} now`}
                    >
                      <Play aria-hidden="true" />
                      {running === s.id ? "Running…" : "Run now"}
                    </Button>
                  </div>
                </div>
              );
            })}
            {adding.map((s) => (
              <div key={s.id} className="item recurring item-pending" aria-busy="true">
                <div className="row">
                  <span className="recurring-marker" aria-hidden="true">
                    <Repeat />
                  </span>
                  <span className="row-title">{s.title}</span>
                  <span className="chip">{cadenceLabel(s)}</span>
                  <span className="meta">adding…</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      {(editing === "new" || activeSchedule) && (
        <ScheduleDialog
          key={editing}
          workspaceId={workspaceId}
          schedule={activeSchedule}
          {...{ run, add, saved, removed }}
          onRan={setRan}
          onClose={() => setEditing(null)}
        />
      )}
    </section>
  );
}

// ScheduleDialog adds a routine (schedule null) or edits/deletes one, or
// runs it now (#116): adds to the top of the backlog, without moving any next
// scheduled run. onRan gets the server's {item, added}.
function ScheduleDialog({ workspaceId, schedule, run, add, saved, removed, onRan, onClose }) {
  const [title, setTitle] = useState(schedule?.title || "");
  const [body, setBody] = useState(schedule?.body || "");
  const [cadence, setCadence] = useState(schedule?.cadence || "daily");
  const [weekday, setWeekday] = useState(schedule?.weekday || "mon");
  const [busy, setBusy] = useState(false);
  const path = schedule ? `/schedules/${schedule.id}` : "/schedules";
  const save = async (e) => {
    e.preventDefault();
    const payload = { title, body, cadence, weekday: cadence === "weekly" ? weekday : "" };
    if (!schedule) {
      onClose();
      return add(payload);
    }
    setBusy(true);
    const sc = await run("PATCH", path, payload);
    setBusy(false);
    if (sc) {
      saved(sc);
      onClose();
    }
  };
  const runNow = async () => {
    setBusy(true);
    const result = await run("POST", `${path}/run`);
    setBusy(false);
    if (result) {
      onClose();
      onRan(result);
    }
  };
  const remove = async () => {
    if (window.confirm(`Delete the routine "${schedule.title}"? Items it already added stay.`) && (await run("DELETE", path)) !== undefined) {
      removed(schedule.id);
      onClose();
    }
  };
  const showNextRun = Boolean(schedule && cadence !== "on_demand" && schedule.next_due_at > 0);
  return (
    <Dialog
      title={schedule ? "Routine" : "New routine"}
      head={
        schedule && (
          <CopyLinkButton
            href={scheduleHref(schedule.id, workspaceId || schedule.workspace_id)}
            label={`Copy link to routine #${schedule.id}`}
            title="Copy link to routine"
          />
        )
      }
      onClose={onClose}
      className="item-dialog"
    >
      <form className="form item-form" onSubmit={save} onKeyDown={submitOnModEnter}>
        <Field label="Title">
          <Input required data-autofocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What needs doing each time?" />
        </Field>
        <Field label="Description">
          <MentionTextarea rows={6} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Instructions for whoever picks it up (Markdown)" />
        </Field>
        <div className="schedule-when">
          <Field label="Repeats">
            <Select value={cadence} onChange={(e) => setCadence(e.target.value)}>
              <option value="hourly">Hourly</option>
              <option value="daily">Daily</option>
              <option value="weekly">Weekly</option>
              <option value="on_demand">On demand</option>
            </Select>
          </Field>
          {cadence === "weekly" && (
            <Field label="On">
              <Select value={weekday} onChange={(e) => setWeekday(e.target.value)}>
                {WEEKDAYS.map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          )}
        </div>
        <p className="muted field-description">
          {cadence === "on_demand"
            ? "Runs manually whenever you click Run now (or run unison schedule run) to add this as a new item at the top of the backlog. If the last run is still open, it's noted on that item instead."
            : cadence === "hourly"
              ? "Each run adds this as a new item at the top of the backlog at the top of every hour. If the last run is still open, the first missed hour is noted on that item and later ones are skipped quietly until it closes."
              : "Each run adds this as a new item at the top of the backlog at 00:00 server time. If the last run is still open, it's noted on that item instead."}
          {showNextRun && ` Next run: ${nextRun(schedule.next_due_at)}.`}
        </p>
        <div className="actions-row dialog-actions">
          {schedule && (
            <Button type="button" variant="ghost" className="button-danger" onClick={remove}>
              <Trash2 aria-hidden="true" />
              Delete
            </Button>
          )}
          <span className="spacer" />
          {schedule && (
            <Button type="button" onClick={runNow} disabled={busy} title="Add this routine to the top of the backlog now; any next scheduled run stays as it is">
              <Play aria-hidden="true" />
              Run now
            </Button>
          )}
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={busy}>
            {schedule ? "Save" : "Add routine"}
          </Button>
        </div>
      </form>
    </Dialog>
  );
}

