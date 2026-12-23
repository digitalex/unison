package store

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"
)

func TestNextDue(t *testing.T) {
	loc := time.FixedZone("server", 2*3600)
	wed := time.Date(2026, 10, 28, 15, 30, 0, 0, loc) // a Wednesday
	for _, c := range []struct {
		cadence, weekday string
		now, want        time.Time
	}{
		{CadenceDaily, "", wed, time.Date(2026, 10, 29, 0, 0, 0, 0, loc)},
		{CadenceDaily, "", time.Date(2026, 10, 28, 0, 0, 0, 0, loc), time.Date(2026, 10, 29, 0, 0, 0, 0, loc)},
		{CadenceWeekly, "fri", wed, time.Date(2026, 10, 30, 0, 0, 0, 0, loc)},
		{CadenceWeekly, "wed", wed, time.Date(2026, 11, 4, 0, 0, 0, 0, loc)},
		{CadenceWeekly, "thu", wed, time.Date(2026, 10, 29, 0, 0, 0, 0, loc)},
		{CadenceWeekly, "sun", time.Date(2026, 12, 31, 9, 0, 0, 0, loc), time.Date(2027, 1, 3, 0, 0, 0, 0, loc)},
		{CadenceHourly, "", wed, time.Date(2026, 10, 28, 16, 0, 0, 0, loc)},
		{CadenceHourly, "", time.Date(2026, 10, 28, 15, 0, 0, 0, loc), time.Date(2026, 10, 28, 16, 0, 0, 0, loc)},
		{CadenceHourly, "", time.Date(2026, 12, 31, 23, 59, 0, 0, loc), time.Date(2027, 1, 1, 0, 0, 0, 0, loc)},
	} {
		if got := nextDue(c.now, c.cadence, c.weekday, ""); !got.Equal(c.want) {
			t.Errorf("nextDue(%v, %s %s) = %v, want %v", c.now, c.cadence, c.weekday, got, c.want)
		}
	}
}

func TestSchedules(t *testing.T) {
	s, now, a, b := setup(t)
	ctx := context.Background()
	for _, in := range []ScheduleInput{
		{Title: " ", Cadence: CadenceDaily},
		{Title: "x", Cadence: "monthly"},
		{Title: "x", Cadence: CadenceHourly, Weekday: "mon"},
		{Title: "x", Cadence: CadenceWeekly},
		{Title: "x", Cadence: CadenceWeekly, Weekday: "someday"},
		{Title: "x", Cadence: CadenceDaily, Weekday: "mon"},
	} {
		if _, _, err := s.AddSchedule(ctx, a, in); !errors.Is(err, ErrInvalid) {
			t.Errorf("AddSchedule(%+v) err = %v, want ErrInvalid", in, err)
		}
	}
	daily, evs, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Triage", Body: "Look at new issues", Cadence: CadenceDaily})
	if err != nil {
		t.Fatal(err)
	}
	if len(evs) != 1 || evs[0].Type != "schedule.added" {
		t.Errorf("add events = %+v", evs)
	}
	if want := nextDue(now.In(pacificLocation), CadenceDaily, "", "").UnixMilli(); daily.NextDueAt != want {
		t.Errorf("next due = %d, want %d", daily.NextDueAt, want)
	}
	weekly, _, err := s.AddSchedule(ctx, b, ScheduleInput{Title: "Dependency updates", Cadence: CadenceWeekly, Weekday: "Monday"})
	if err != nil {
		t.Fatal(err)
	}
	if weekly.Weekday != "mon" {
		t.Errorf("weekday = %q, want mon", weekly.Weekday)
	}

	// Editing the cadence moves the next run; editing the title doesn't.
	title := "Release notes"
	got, _, err := s.EditSchedule(ctx, a, weekly.ID, SchedulePatch{Title: &title})
	if err != nil || got.Title != title || got.NextDueAt != weekly.NextDueAt {
		t.Fatalf("edit title = %+v, %v", got, err)
	}
	daily2 := CadenceDaily
	got, evs, err = s.EditSchedule(ctx, a, weekly.ID, SchedulePatch{Cadence: &daily2})
	if err != nil || got.Cadence != CadenceDaily || got.Weekday != "" || got.NextDueAt != daily.NextDueAt {
		t.Fatalf("edit cadence = %+v, %v", got, err)
	}
	if len(evs) != 1 || evs[0].Type != "schedule.updated" {
		t.Errorf("edit events = %+v", evs)
	}

	list, err := s.ListSchedules(ctx, a.WorkspaceID)
	if err != nil || len(list) != 2 {
		t.Fatalf("list = %+v, %v", list, err)
	}
	if evs, err := s.RemoveSchedule(ctx, a, daily.ID); err != nil || len(evs) != 1 || evs[0].Type != "schedule.removed" {
		t.Fatalf("remove = %+v, %v", evs, err)
	}
	if _, err := s.RemoveSchedule(ctx, a, daily.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("second remove err = %v, want ErrNotFound", err)
	}
	if list, _ := s.ListSchedules(ctx, a.WorkspaceID); len(list) != 1 {
		t.Errorf("after remove list = %+v", list)
	}
}

// TestMaterializeSchedules: a due schedule becomes an item at the top of the
// backlog (backlog.added, linked by schedule_id), once; while that run is
// open, later runs are noted as missed instead of piling up; after it's done
// the next run adds a new item; a weekly one waits for its day; removing a
// schedule leaves its items and stops its runs.
func TestMaterializeSchedules(t *testing.T) {
	s, now, a, _ := setup(t)
	ctx := context.Background()
	sweep := func() []string {
		t.Helper()
		evs, err := s.MaterializeSchedules(ctx)
		if err != nil {
			t.Fatal(err)
		}
		// System events, so they wake and notify the schedule's creator too.
		for _, ev := range evs {
			if ev.ActorID != 0 {
				t.Errorf("%s by actor %d, want 0 (the system)", ev.Type, ev.ActorID)
			}
		}
		return eventTypes(evs)
	}
	advanceTo := func(ms int64) { *now = time.UnixMilli(ms) }
	queued := func() []Item {
		t.Helper()
		items, _, err := s.ListBacklog(ctx, a.WorkspaceID, "")
		if err != nil {
			t.Fatal(err)
		}
		return items
	}

	s.AddItem(ctx, a, "Existing work", "", 0)
	daily, _, _ := s.AddSchedule(ctx, a, ScheduleInput{Title: "Triage", Body: "Look at new issues", Cadence: CadenceDaily})
	if got := sweep(); len(got) != 0 {
		t.Fatalf("before it's due: events %v", got)
	}

	// Due: one item, on top, linked to the schedule; sweeping again adds nothing.
	advanceTo(daily.NextDueAt + 1000)
	if got := sweep(); !equal(got, []string{"backlog.added"}) {
		t.Fatalf("due: events %v, want one backlog.added", got)
	}
	items := queued()
	run := items[0]
	if run.Title != "Triage" || run.Body != "Look at new issues" || run.Position != 1 || run.ScheduleID == nil || *run.ScheduleID != daily.ID || run.CreatedBy != a.ID {
		t.Fatalf("run = %+v, want Triage on top, from schedule %d, by its creator", run, daily.ID)
	}
	if len(items) != 2 || items[1].Title != "Existing work" {
		t.Errorf("queue = %+v, want the run above the existing item", items)
	}
	if got := sweep(); len(got) != 0 {
		t.Errorf("same tick again: events %v", got)
	}
	list, _ := s.ListSchedules(ctx, a.WorkspaceID)
	if list[0].NextDueAt != nextDue(now.In(pacificLocation), CadenceDaily, "", "").UnixMilli() {
		t.Errorf("next due = %d, want the next midnight", list[0].NextDueAt)
	}

	// Next day, the run is still open: no second item, a missed-run comment.
	advanceTo(list[0].NextDueAt + 1000)
	if got := sweep(); !equal(got, []string{"comment.added"}) {
		t.Fatalf("missed: events %v, want a comment", got)
	}
	if n := len(queued()); n != 2 {
		t.Errorf("missed: %d queued items, want 2 (no pile-up)", n)
	}
	comments, _ := s.ListComments(ctx, a.WorkspaceID, run.ID)
	if len(comments) != 1 || !strings.Contains(comments[0].Body, "Missed") {
		t.Errorf("comments = %+v, want one missed-run note", comments)
	}

	// Done, then the next run adds a new item again.
	if _, _, err := s.CloseItem(ctx, a, run.ID, "triaged"); err != nil {
		t.Fatal(err)
	}
	list, _ = s.ListSchedules(ctx, a.WorkspaceID)
	advanceTo(list[0].NextDueAt + 1000)
	if got := sweep(); !equal(got, []string{"backlog.added"}) {
		t.Fatalf("after done: events %v", got)
	}
	if again := queued()[0]; again.ID == run.ID || again.ScheduleID == nil || *again.ScheduleID != daily.ID {
		t.Errorf("new run = %+v", again)
	}

	// A weekly schedule only runs on its day.
	day := weekdays[now.AddDate(0, 0, 3).Weekday()]
	weekly, _, _ := s.AddSchedule(ctx, a, ScheduleInput{Title: "Dependency updates", Cadence: CadenceWeekly, Weekday: day})
	if _, err := s.RemoveSchedule(ctx, a, daily.ID); err != nil {
		t.Fatal(err)
	}
	if weekly.NextDueAt <= now.UnixMilli() {
		t.Fatalf("weekly next due %d is not in the future", weekly.NextDueAt)
	}
	advanceTo(weekly.NextDueAt - 1000)
	if got := sweep(); len(got) != 0 {
		t.Errorf("before its day: events %v (the removed daily must not run either)", got)
	}
	advanceTo(weekly.NextDueAt + 1000)
	if got := sweep(); !equal(got, []string{"backlog.added"}) {
		t.Errorf("on its day: events %v", got)
	}

	// The removed daily's items stay.
	all, _, _ := s.ListBacklog(ctx, a.WorkspaceID, "all")
	fromDaily := 0
	for _, it := range all {
		if it.ScheduleID != nil && *it.ScheduleID == daily.ID {
			fromDaily++
		}
	}
	if fromDaily != 2 {
		t.Errorf("%d items from the removed schedule, want 2 (kept)", fromDaily)
	}
}

func TestRunSchedule(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()
	sc, _, _ := s.AddSchedule(ctx, a, ScheduleInput{Title: "Triage", Body: "Look at new issues", Cadence: CadenceDaily})
	s.AddItem(ctx, a, "Existing work", "", 0)

	// Run now: a new item on top, by the schedule's creator, as a system event.
	it, added, evs, err := s.RunSchedule(ctx, b, sc.ID)
	if err != nil || !added {
		t.Fatalf("RunSchedule = %v, added %v", err, added)
	}
	if got := eventTypes(evs); !equal(got, []string{"backlog.added"}) || evs[0].ActorID != 0 {
		t.Errorf("events %v by actor %d, want one backlog.added by the system", got, evs[0].ActorID)
	}
	if it.Title != "Triage" || it.Position != 1 || it.ScheduleID == nil || *it.ScheduleID != sc.ID || it.CreatedBy != a.ID {
		t.Errorf("item = %+v, want Triage on top, from schedule %d, by its creator", it, sc.ID)
	}
	// The next scheduled run is unchanged.
	list, _ := s.ListSchedules(ctx, a.WorkspaceID)
	if list[0].NextDueAt != sc.NextDueAt {
		t.Errorf("next due moved from %d to %d", sc.NextDueAt, list[0].NextDueAt)
	}

	// Again while that run is open: no new item, a note on the open one.
	again, added, evs, err := s.RunSchedule(ctx, b, sc.ID)
	if err != nil || added || again.ID != it.ID {
		t.Fatalf("second run = %+v, added %v, %v; want a note on #%d", again, added, err, it.ID)
	}
	if got := eventTypes(evs); !equal(got, []string{"comment.added"}) {
		t.Errorf("second run events %v, want one comment.added", got)
	}
	comments, _ := s.ListComments(ctx, a.WorkspaceID, it.ID)
	if len(comments) != 1 || !strings.Contains(comments[0].Body, b.Name+" ran this recurring task now") {
		t.Errorf("comments = %+v, want one run-now note", comments)
	}

	if _, _, _, err := s.RunSchedule(ctx, b, 999); !errors.Is(err, ErrNotFound) {
		t.Errorf("unknown schedule: %v, want ErrNotFound", err)
	}
}

// TestHourlySchedule (#295): an hourly schedule runs at the top of every
// hour; while its run stays open only the first missed hour is noted, the
// rest pass quietly (Run now still notes), until the run closes.
func TestHourlySchedule(t *testing.T) {
	s, now, a, _ := setup(t)
	ctx := context.Background()
	sweep := func() []string {
		t.Helper()
		evs, err := s.MaterializeSchedules(ctx)
		if err != nil {
			t.Fatal(err)
		}
		return eventTypes(evs)
	}
	nextHour := func() {
		t.Helper()
		list, _ := s.ListSchedules(ctx, a.WorkspaceID)
		*now = time.UnixMilli(list[0].NextDueAt + 1000)
	}

	hourly, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Check the queue", Cadence: CadenceHourly})
	if err != nil {
		t.Fatal(err)
	}
	if want := nextDue(now.In(pacificLocation), CadenceHourly, "", ""); hourly.NextDueAt != want.UnixMilli() || want.Minute() != 0 || want.Sub(*now) > time.Hour {
		t.Fatalf("next due = %v, want the next top of the hour after %v", time.UnixMilli(hourly.NextDueAt), *now)
	}
	nextHour()
	if got := sweep(); !equal(got, []string{"backlog.added"}) {
		t.Fatalf("due: events %v", got)
	}
	run := firstItem(t, s, a.WorkspaceID)
	if list, _ := s.ListSchedules(ctx, a.WorkspaceID); list[0].NextDueAt-now.UnixMilli() > time.Hour.Milliseconds() {
		t.Errorf("next due %d is more than an hour away", list[0].NextDueAt)
	}

	nextHour()
	if got := sweep(); !equal(got, []string{"comment.added"}) {
		t.Fatalf("first missed hour: events %v, want a note", got)
	}
	for i := 0; i < 3; i++ {
		nextHour()
		if got := sweep(); len(got) != 0 {
			t.Fatalf("later missed hour %d: events %v, want none", i, got)
		}
	}
	if _, added, _, err := s.RunSchedule(ctx, a, hourly.ID); err != nil || added {
		t.Fatalf("run now: added %v, %v", added, err)
	}
	comments, _ := s.ListComments(ctx, a.WorkspaceID, run.ID)
	if len(comments) != 2 || !strings.Contains(comments[0].Body, "Missed") || !strings.Contains(comments[1].Body, "ran this recurring task now") {
		t.Errorf("comments = %+v, want one missed-run note and one run-now note", comments)
	}

	// Closed: the next hour adds a new run, whose first miss is noted again.
	if _, _, err := s.CloseItem(ctx, a, run.ID, "done"); err != nil {
		t.Fatal(err)
	}
	nextHour()
	if got := sweep(); !equal(got, []string{"backlog.added"}) {
		t.Fatalf("after close: events %v", got)
	}
	nextHour()
	if got := sweep(); !equal(got, []string{"comment.added"}) {
		t.Errorf("new run's first miss: events %v", got)
	}

	// Switching cadence to hourly drops the weekday and time_of_day.
	weekly, _, _ := s.AddSchedule(ctx, a, ScheduleInput{Title: "Weekly", Cadence: CadenceWeekly, Weekday: "fri", TimeOfDay: "09:30"})
	h := CadenceHourly
	if got, _, err := s.EditSchedule(ctx, a, weekly.ID, SchedulePatch{Cadence: &h}); err != nil || got.Weekday != "" || got.TimeOfDay != "" || got.Cadence != CadenceHourly {
		t.Errorf("weekly → hourly = %+v, %v", got, err)
	}
}

func TestOnDemandSchedules(t *testing.T) {
	s, now, a, _ := setup(t)
	ctx := context.Background()

	// Reject weekday on on_demand.
	if _, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Deploy", Cadence: CadenceOnDemand, Weekday: "mon"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("on_demand with weekday err = %v, want ErrInvalid", err)
	}

	// Add on_demand BEFORE timed schedules so ID is smaller, verifying ORDER BY puts timed first and on_demand last.
	manual1, evs, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Release checklist", Body: "Verify tag & notes", Cadence: CadenceOnDemand})
	if err != nil {
		t.Fatal(err)
	}
	if manual1.Cadence != CadenceOnDemand || manual1.NextDueAt != 0 || manual1.Weekday != "" {
		t.Fatalf("manual1 = %+v, want on_demand with NextDueAt=0", manual1)
	}
	if len(evs) != 1 || evs[0].Type != "schedule.added" {
		t.Fatalf("add events = %+v", evs)
	}

	daily, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Daily triage", Cadence: CadenceDaily})
	if err != nil {
		t.Fatal(err)
	}
	hourly, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Hourly health", Cadence: CadenceHourly})
	if err != nil {
		t.Fatal(err)
	}
	manual2, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Postmortem template", Cadence: CadenceOnDemand})
	if err != nil {
		t.Fatal(err)
	}

	// Editing title/body on on_demand preserves NextDueAt=0 and keeps it sorted after timed schedules.
	newBody := "Verify tag, changelog, and smoke tests"
	edited, _, err := s.EditSchedule(ctx, a, manual1.ID, SchedulePatch{Body: &newBody})
	if err != nil || edited.NextDueAt != 0 || edited.Body != newBody {
		t.Fatalf("edit body on on_demand = %+v, %v", edited, err)
	}

	list, err := s.ListSchedules(ctx, a.WorkspaceID)
	if err != nil || len(list) != 4 {
		t.Fatalf("ListSchedules = %+v, %v", list, err)
	}
	// Hourly due soonest, then daily, then manual1, then manual2.
	wantOrder := []int64{hourly.ID, daily.ID, manual1.ID, manual2.ID}
	for i, wantID := range wantOrder {
		if list[i].ID != wantID {
			t.Fatalf("list[%d].ID = %d, want %d (full list: %+v)", i, list[i].ID, wantID, list)
		}
	}
	if list[2].NextDueAt != 0 || list[3].NextDueAt != 0 {
		t.Fatalf("on_demand NextDueAt in ListSchedules = %d, %d; want 0, 0", list[2].NextDueAt, list[3].NextDueAt)
	}

	// RunSchedule works identically on on_demand: first run adds top-of-backlog item, second while open notes on it.
	item, added, _, err := s.RunSchedule(ctx, a, manual1.ID)
	if err != nil || !added || item.Title != "Release checklist" || item.ScheduleID == nil || *item.ScheduleID != manual1.ID {
		t.Fatalf("RunSchedule(on_demand) = %+v, added=%v, err=%v", item, added, err)
	}
	item2, added2, _, err := s.RunSchedule(ctx, a, manual1.ID)
	if err != nil || added2 || item2.ID != item.ID {
		t.Fatalf("second RunSchedule(on_demand) while open = %+v, added=%v, err=%v", item2, added2, err)
	}

	// Remove timed schedules and advance clock 10 years: MaterializeSchedules never fires on_demand or adds missed-run notes.
	if _, err := s.RemoveSchedule(ctx, a, hourly.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.RemoveSchedule(ctx, a, daily.ID); err != nil {
		t.Fatal(err)
	}
	*now = now.AddDate(10, 0, 0)
	if sweepEvs, err := s.MaterializeSchedules(ctx); err != nil || len(sweepEvs) != 0 {
		t.Fatalf("MaterializeSchedules with open on_demand item = %+v, %v; want no events", sweepEvs, err)
	}
	comments, _ := s.ListComments(ctx, a.WorkspaceID, item.ID)
	if len(comments) != 1 || strings.Contains(comments[0].Body, "Missed") {
		t.Fatalf("unexpected missed-run note on on_demand item: %+v", comments)
	}

	// Switching on_demand -> weekly sets weekday & future NextDueAt; switching weekly -> on_demand clears weekday & NextDueAt.
	wk := CadenceWeekly
	fri := "Friday"
	toWeekly, _, err := s.EditSchedule(ctx, a, manual2.ID, SchedulePatch{Cadence: &wk, Weekday: &fri})
	if err != nil || toWeekly.Cadence != CadenceWeekly || toWeekly.Weekday != "fri" || toWeekly.NextDueAt <= now.UnixMilli() {
		t.Fatalf("on_demand → weekly = %+v, %v", toWeekly, err)
	}
	od := CadenceOnDemand
	backToManual, _, err := s.EditSchedule(ctx, a, manual2.ID, SchedulePatch{Cadence: &od})
	if err != nil || backToManual.Cadence != CadenceOnDemand || backToManual.Weekday != "" || backToManual.NextDueAt != 0 {
		t.Fatalf("weekly → on_demand = %+v, %v", backToManual, err)
	}
}

func TestScheduleTimeOfDay(t *testing.T) {
	s, now, a, _ := setup(t)
	ctx := context.Background()

	// Set clock to Wednesday 2026-12-09 09:00:00 Pacific time.
	*now = time.Date(2026, 12, 9, 9, 0, 0, 0, pacificLocation)

	// Invalid formats and hourly / on_demand + time_of_day are rejected.
	for _, in := range []ScheduleInput{
		{Title: "x", Cadence: CadenceHourly, TimeOfDay: "09:30"},
		{Title: "x", Cadence: CadenceOnDemand, TimeOfDay: "09:30"},
		{Title: "x", Cadence: CadenceDaily, TimeOfDay: "24:00"},
		{Title: "x", Cadence: CadenceDaily, TimeOfDay: "12:60"},
		{Title: "x", Cadence: CadenceDaily, TimeOfDay: "9:5"},
		{Title: "x", Cadence: CadenceDaily, TimeOfDay: "noon"},
	} {
		if _, _, err := s.AddSchedule(ctx, a, in); !errors.Is(err, ErrInvalid) {
			t.Errorf("AddSchedule(%+v) err = %v, want ErrInvalid", in, err)
		}
	}

	// Single-digit hour "9:30" canonicalizes to "09:30" and picks today 09:30 PT (since 09:30 > 09:00).
	standup, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Standup", Cadence: CadenceDaily, TimeOfDay: "9:30"})
	if err != nil {
		t.Fatalf("AddSchedule(9:30): %v", err)
	}
	if standup.TimeOfDay != "09:30" {
		t.Errorf("TimeOfDay = %q, want 09:30", standup.TimeOfDay)
	}
	wantToday := time.Date(2026, 12, 9, 9, 30, 0, 0, pacificLocation).UnixMilli()
	if standup.NextDueAt != wantToday {
		t.Errorf("NextDueAt = %v, want %v", time.UnixMilli(standup.NextDueAt).In(pacificLocation), time.UnixMilli(wantToday).In(pacificLocation))
	}

	// Earlier time today ("08:00") advances to tomorrow 08:00 PT.
	early, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Early", Cadence: CadenceDaily, TimeOfDay: "08:00"})
	if err != nil {
		t.Fatalf("AddSchedule(08:00): %v", err)
	}
	wantTomorrow := time.Date(2026, 12, 10, 8, 0, 0, 0, pacificLocation).UnixMilli()
	if early.NextDueAt != wantTomorrow {
		t.Errorf("early NextDueAt = %v, want %v", time.UnixMilli(early.NextDueAt).In(pacificLocation), time.UnixMilli(wantTomorrow).In(pacificLocation))
	}

	// Weekly on Wed at 14:15 PT (still in the future today) picks today 14:15 PT;
	// weekly on Wed at 09:00 PT (exact boundary) advances to next Wed 09:00 PT.
	wedLater, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Wed afternoon", Cadence: CadenceWeekly, Weekday: "wed", TimeOfDay: "14:15"})
	if err != nil {
		t.Fatalf("AddSchedule(wed 14:15): %v", err)
	}
	if want := time.Date(2026, 12, 9, 14, 15, 0, 0, pacificLocation).UnixMilli(); wedLater.NextDueAt != want {
		t.Errorf("wedLater NextDueAt = %v, want %v", time.UnixMilli(wedLater.NextDueAt).In(pacificLocation), time.UnixMilli(want).In(pacificLocation))
	}
	wedExact, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Wed exact", Cadence: CadenceWeekly, Weekday: "wed", TimeOfDay: "09:00"})
	if err != nil {
		t.Fatalf("AddSchedule(wed 09:00): %v", err)
	}
	if want := time.Date(2026, 12, 16, 9, 0, 0, 0, pacificLocation).UnixMilli(); wedExact.NextDueAt != want {
		t.Errorf("wedExact NextDueAt = %v, want %v", time.UnixMilli(wedExact.NextDueAt).In(pacificLocation), time.UnixMilli(want).In(pacificLocation))
	}

	// Editing an existing midnight schedule with "00:00" or "" preserves NextDueAt.
	midnight, _, err := s.AddSchedule(ctx, a, ScheduleInput{Title: "Midnight", Cadence: CadenceDaily})
	if err != nil {
		t.Fatalf("AddSchedule(midnight): %v", err)
	}
	*now = now.Add(time.Hour)
	zero := "00:00"
	editedMidnight, _, err := s.EditSchedule(ctx, a, midnight.ID, SchedulePatch{TimeOfDay: &zero})
	if err != nil || editedMidnight.NextDueAt != midnight.NextDueAt {
		t.Errorf("edit midnight with 00:00 = %+v (%v), want preserved NextDueAt %d", editedMidnight, err, midnight.NextDueAt)
	}

	// Clearing time_of_day with "" resets back to midnight.
	empty := ""
	cleared, _, err := s.EditSchedule(ctx, a, standup.ID, SchedulePatch{TimeOfDay: &empty})
	if err != nil || cleared.TimeOfDay != "" {
		t.Errorf("clear time_of_day = %+v (%v), want empty TimeOfDay", cleared, err)
	}

	// Switching a timed daily schedule to on_demand clears time_of_day and NextDueAt.
	od := CadenceOnDemand
	switched, _, err := s.EditSchedule(ctx, a, early.ID, SchedulePatch{Cadence: &od})
	if err != nil || switched.Cadence != CadenceOnDemand || switched.TimeOfDay != "" || switched.NextDueAt != 0 {
		t.Errorf("daily → on_demand = %+v (%v)", switched, err)
	}
}

func firstItem(t *testing.T, s *Store, ws string) Item {
	t.Helper()
	items, _, err := s.ListBacklog(context.Background(), ws, "")
	if err != nil || len(items) == 0 {
		t.Fatalf("backlog = %+v, %v", items, err)
	}
	return items[0]
}
