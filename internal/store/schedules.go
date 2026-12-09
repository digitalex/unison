package store

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"math"
	"strings"
	"time"
)

// Schedule is a routine or recurring task: a backlog item that comes due daily,
// or weekly on a weekday, at 00:00 server time (#111), hourly at the top of
// every hour (#295), or manually on demand (#419). Due runs become backlog
// items at the top of the backlog (#112).
type Schedule struct {
	ID          int64  `json:"id"`
	WorkspaceID string `json:"workspace_id"`
	Title       string `json:"title"`
	Body        string `json:"body"`
	Cadence     string `json:"cadence"`           // "hourly", "daily", "weekly" or "on_demand"
	Weekday     string `json:"weekday,omitempty"` // "mon" … "sun", for weekly
	CreatedBy   int64  `json:"created_by"`
	CreatedAt   int64  `json:"created_at"`
	NextDueAt   int64  `json:"next_due_at"`
}

// ScheduleInput holds the fields for adding a schedule.
type ScheduleInput struct {
	Title   string `json:"title"`
	Body    string `json:"body"`
	Cadence string `json:"cadence"`
	Weekday string `json:"weekday"`
}

// SchedulePatch holds optional schedule field updates. Changing the cadence
// or weekday moves the next run to the new cadence's next boundary (or clears
// it when switching to on_demand).
type SchedulePatch struct {
	Title   *string `json:"title"`
	Body    *string `json:"body"`
	Cadence *string `json:"cadence"`
	Weekday *string `json:"weekday"`
}

const (
	CadenceHourly   = "hourly"
	CadenceDaily    = "daily"
	CadenceWeekly   = "weekly"
	CadenceOnDemand = "on_demand"

	// onDemandNextDueAt is stored in SQL next_due_at for on_demand routines so
	// ORDER BY next_due_at, id naturally sorts them after all timed routines and
	// sweeps never match them; scanSchedules normalizes NextDueAt to 0 in Go/JSON.
	onDemandNextDueAt int64 = math.MaxInt64
)

var weekdays = []string{"sun", "mon", "tue", "wed", "thu", "fri", "sat"}

// checkCadence validates a cadence and weekday, returning the weekday in its
// canonical three-letter form ("" for hourly, daily, and on_demand).
func checkCadence(cadence, weekday string) (string, error) {
	weekday = strings.ToLower(strings.TrimSpace(weekday))
	switch cadence {
	case CadenceHourly, CadenceDaily, CadenceOnDemand:
		if weekday != "" {
			return "", fmt.Errorf("%w: only weekly schedules have a weekday", ErrInvalid)
		}
		return "", nil
	case CadenceWeekly:
		if len(weekday) >= 3 {
			for _, d := range weekdays {
				if strings.HasPrefix(weekday, d) {
					return d, nil
				}
			}
		}
		return "", fmt.Errorf("%w: a weekly schedule needs a weekday (mon … sun), got %q", ErrInvalid, weekday)
	}
	return "", fmt.Errorf("%w: unknown cadence %q (want hourly, daily, weekly or on_demand)", ErrInvalid, cadence)
}

func dbNextDueAt(cadence string, nextDueAt int64) int64 {
	if cadence == CadenceOnDemand {
		return onDemandNextDueAt
	}
	return nextDueAt
}

// nextDue is the first 00:00 strictly after now (in now's location, the
// server's time zone) that falls on the cadence: any day, or the weekday.
// Hourly, it is the next top of the hour.
func nextDue(now time.Time, cadence, weekday string) time.Time {
	y, m, d := now.Date()
	if cadence == CadenceHourly {
		return time.Date(y, m, d, now.Hour()+1, 0, 0, 0, now.Location())
	}
	t := time.Date(y, m, d+1, 0, 0, 0, 0, now.Location())
	if cadence == CadenceWeekly {
		for weekdays[t.Weekday()] != weekday {
			t = t.AddDate(0, 0, 1)
		}
	}
	return t
}

const scheduleCols = `id, workspace_id, title, body, cadence, weekday, created_by, created_at, next_due_at`

func scanSchedules(rows *sql.Rows) ([]Schedule, error) {
	defer rows.Close()
	out := []Schedule{}
	for rows.Next() {
		var sc Schedule
		if err := rows.Scan(&sc.ID, &sc.WorkspaceID, &sc.Title, &sc.Body, &sc.Cadence, &sc.Weekday,
			&sc.CreatedBy, &sc.CreatedAt, &sc.NextDueAt); err != nil {
			return nil, err
		}
		if sc.Cadence == CadenceOnDemand {
			sc.NextDueAt = 0
		}
		out = append(out, sc)
	}
	return out, rows.Err()
}

func getSchedule(t *tx, wsID string, id int64) (*Schedule, error) {
	rows, err := t.Query(`SELECT `+scheduleCols+` FROM schedules WHERE workspace_id = ? AND id = ?`, wsID, id)
	if err != nil {
		return nil, err
	}
	list, err := scanSchedules(rows)
	if err != nil {
		return nil, err
	}
	if len(list) == 0 {
		return nil, fmt.Errorf("schedule %d: %w", id, ErrNotFound)
	}
	return &list[0], nil
}

// ListSchedules returns a workspace's schedules, soonest due first, with
// on-demand routines sorted after timed schedules.
func (s *Store) ListSchedules(ctx context.Context, wsID string) ([]Schedule, error) {
	rows, err := s.db.QueryContext(ctx, `SELECT `+scheduleCols+` FROM schedules WHERE workspace_id = ? ORDER BY next_due_at, id`, wsID)
	if err != nil {
		return nil, err
	}
	return scanSchedules(rows)
}

// AddSchedule adds a routine or recurring task to the actor's workspace and
// records schedule.added. Timed routines come due at the cadence's next
// boundary; on-demand routines have NextDueAt 0 and never auto-fire.
func (s *Store) AddSchedule(ctx context.Context, actor *Participant, in ScheduleInput) (*Schedule, []Event, error) {
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, nil, fmt.Errorf("%w: schedule title is required", ErrInvalid)
	}
	weekday, err := checkCadence(in.Cadence, in.Weekday)
	if err != nil {
		return nil, nil, err
	}
	sc := &Schedule{WorkspaceID: actor.WorkspaceID, Title: title, Body: in.Body, Cadence: in.Cadence, Weekday: weekday, CreatedBy: actor.ID}
	evs, err := s.tx(ctx, func(t *tx, log *eventLog) error {
		sc.CreatedAt = log.now
		if sc.Cadence == CadenceOnDemand {
			sc.NextDueAt = 0
		} else {
			sc.NextDueAt = nextDue(s.now(), sc.Cadence, sc.Weekday).UnixMilli()
		}
		var err error
		if sc.ID, err = t.insert(`INSERT INTO schedules (workspace_id, title, body, cadence, weekday, created_by, created_at, next_due_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?)`, "id",
			sc.WorkspaceID, sc.Title, sc.Body, sc.Cadence, sc.Weekday, sc.CreatedBy, sc.CreatedAt, dbNextDueAt(sc.Cadence, sc.NextDueAt)); err != nil {
			return err
		}
		return log.add(actor.WorkspaceID, "schedule.added", actor.ID, sc)
	})
	if err != nil {
		return nil, nil, err
	}
	return sc, evs, nil
}

// EditSchedule changes a schedule and records schedule.updated.
func (s *Store) EditSchedule(ctx context.Context, actor *Participant, id int64, p SchedulePatch) (*Schedule, []Event, error) {
	var sc *Schedule
	evs, err := s.tx(ctx, func(t *tx, log *eventLog) error {
		var err error
		if sc, err = getSchedule(t, actor.WorkspaceID, id); err != nil {
			return err
		}
		if p.Title != nil {
			if sc.Title = strings.TrimSpace(*p.Title); sc.Title == "" {
				return fmt.Errorf("%w: schedule title is required", ErrInvalid)
			}
		}
		if p.Body != nil {
			sc.Body = *p.Body
		}
		if p.Cadence != nil || p.Weekday != nil {
			cadence, weekday := sc.Cadence, sc.Weekday
			if p.Cadence != nil {
				cadence = *p.Cadence
				if cadence != CadenceWeekly && p.Weekday == nil {
					weekday = ""
				}
			}
			if p.Weekday != nil {
				weekday = *p.Weekday
			}
			if weekday, err = checkCadence(cadence, weekday); err != nil {
				return err
			}
			if cadence == CadenceOnDemand {
				sc.Cadence, sc.Weekday, sc.NextDueAt = CadenceOnDemand, "", 0
			} else if cadence != sc.Cadence || weekday != sc.Weekday {
				sc.Cadence, sc.Weekday = cadence, weekday
				sc.NextDueAt = nextDue(s.now(), cadence, weekday).UnixMilli()
			}
		}
		if _, err := t.Exec(`UPDATE schedules SET title = ?, body = ?, cadence = ?, weekday = ?, next_due_at = ? WHERE id = ?`,
			sc.Title, sc.Body, sc.Cadence, sc.Weekday, dbNextDueAt(sc.Cadence, sc.NextDueAt), sc.ID); err != nil {
			return err
		}
		return log.add(actor.WorkspaceID, "schedule.updated", actor.ID, sc)
	})
	if err != nil {
		return nil, nil, err
	}
	return sc, evs, nil
}

// RemoveSchedule deletes a schedule and records schedule.removed. Items it
// already created stay.
func (s *Store) RemoveSchedule(ctx context.Context, actor *Participant, id int64) ([]Event, error) {
	return s.tx(ctx, func(t *tx, log *eventLog) error {
		sc, err := getSchedule(t, actor.WorkspaceID, id)
		if err != nil {
			return err
		}
		if _, err := t.Exec(`DELETE FROM schedules WHERE id = ?`, sc.ID); err != nil {
			return err
		}
		return log.add(actor.WorkspaceID, "schedule.removed", actor.ID, sc)
	})
}

// MaterializeSchedules turns due schedules into work (#112), across all
// workspaces: for each timed schedule whose next run is due, a new backlog item
// at the top of the queue (a normal backlog.added, so waits, pushes and the chat
// activity line all see it), unless the previous run is still open or
// assigned. Then the run is recorded as missed on that item instead, so
// nothing piles up. Either way the next run moves to the schedule's next
// boundary after now (not after completion), so a long downtime is one run.
// On-demand routines never fire automatically (#419).
func (s *Store) MaterializeSchedules(ctx context.Context) ([]Event, error) {
	loc := s.now().Location() // Like AddSchedule's, for the same midnights.
	return s.tx(ctx, func(t *tx, log *eventLog) error {
		rows, err := t.Query(`SELECT `+scheduleCols+` FROM schedules WHERE cadence != ? AND next_due_at <= ? ORDER BY next_due_at, id`, CadenceOnDemand, log.now)
		if err != nil {
			return err
		}
		due, err := scanSchedules(rows)
		if err != nil {
			return err
		}
		for i := range due {
			if err := runSchedule(t, log, &due[i], loc); err != nil {
				return fmt.Errorf("schedule %d: %w", due[i].ID, err)
			}
		}
		return nil
	})
}

// runSchedule makes one due run of sc (see MaterializeSchedules).
func runSchedule(t *tx, log *eventLog, sc *Schedule, loc *time.Location) error {
	if sc.Cadence == CadenceOnDemand {
		return nil
	}
	next := nextDue(time.UnixMilli(log.now).In(loc), sc.Cadence, sc.Weekday).UnixMilli()
	// Advancing only from the due time we read makes overlapping sweeps (or
	// several server instances) run it once.
	res, err := t.Exec(`UPDATE schedules SET next_due_at = ? WHERE id = ? AND next_due_at = ?`, next, sc.ID, sc.NextDueAt)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return nil
	}
	note := fmt.Sprintf(missedPrefix+" due %s: this item was still open, so no new one was added.",
		time.UnixMilli(sc.NextDueAt).In(loc).Format("Mon 2 Jan 15:04"))
	if sc.Cadence == CadenceHourly {
		note += " Further missed hourly runs won't be noted until it closes."
	}
	_, _, err = runOnce(t, log, sc, note, sc.Cadence == CadenceHourly)
	return err
}

// missedPrefix starts the note a due run leaves on a still-open item.
const missedPrefix = "🔁 Missed the scheduled run"

// RunSchedule runs a schedule now (#116), doing exactly what a due run does:
// a new item at the top of the backlog, or, if the previous run is still
// open, a note on that item. The next scheduled run stays where it was. It
// returns the item added or noted on, and whether it was added.
func (s *Store) RunSchedule(ctx context.Context, actor *Participant, id int64) (*Item, bool, []Event, error) {
	var it *Item
	var added bool
	evs, err := s.tx(ctx, func(t *tx, log *eventLog) error {
		sc, err := getSchedule(t, actor.WorkspaceID, id)
		if err != nil {
			return err
		}
		it, added, err = runOnce(t, log, sc, fmt.Sprintf("🔁 %s ran this recurring task now, but this item was still open, so no new one was added.", actor.Name), false)
		return err
	})
	if err != nil {
		return nil, false, nil, err
	}
	return it, added, evs, nil
}

// runOnce makes one run of sc: a new item, or missNote on its open run. With
// quiet, a miss is noted only if the open run has no missed-run note yet, so
// an hourly task left open all day gets one note, not 24 (#295).
func runOnce(t *tx, log *eventLog, sc *Schedule, missNote string, quiet bool) (*Item, bool, error) {
	// Runs are created as the schedule's creator, like the items they add.
	creator := &Participant{ID: sc.CreatedBy, WorkspaceID: sc.WorkspaceID}
	var open int64
	err := t.QueryRow(`SELECT id FROM items WHERE schedule_id = ? AND status != ? ORDER BY id DESC LIMIT 1`, sc.ID, StatusDone).Scan(&open)
	switch {
	case err == nil:
		if quiet {
			var noted int
			if err := t.QueryRow(`SELECT COUNT(*) FROM item_comments WHERE item_id = ? AND body LIKE ?`, open, missedPrefix+"%").Scan(&noted); err != nil {
				return nil, false, err
			}
			if noted > 0 {
				it, err := getItemByID(t, sc.WorkspaceID, open)
				return it, false, err
			}
		}
		it, err := missedRun(t, log, creator, open, missNote)
		return it, false, err
	case !errors.Is(err, sql.ErrNoRows):
		return nil, false, err
	}
	it, err := addItem(t, log, creator, sc.Title, sc.Body, 1, nil, &sc.ID)
	return it, true, err
}

// missedRun notes on a schedule's still-open item that a run came and went
// without adding one: a comment, so the count of missed runs is in its history.
func missedRun(t *tx, log *eventLog, creator *Participant, itemID int64, note string) (*Item, error) {
	c := &Comment{ItemID: itemID, WorkspaceID: creator.WorkspaceID, AuthorID: creator.ID, CreatedAt: log.now, Body: note}
	id, err := t.insert(`INSERT INTO item_comments (item_id, workspace_id, author_id, body, created_at) VALUES (?, ?, ?, ?, ?)`, "id",
		c.ItemID, c.WorkspaceID, c.AuthorID, c.Body, c.CreatedAt)
	if err != nil {
		return nil, err
	}
	c.ID = id
	it, err := getItemByID(t, creator.WorkspaceID, itemID)
	if err != nil {
		return nil, err
	}
	c.ItemNumber = it.DisplayNumber()
	// The note is by the creator, the event by the system (see addItem).
	return it, log.add(creator.WorkspaceID, "comment.added", 0, CommentEvent{Comment: c, Item: it})
}
