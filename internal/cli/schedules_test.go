package cli

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

func TestScheduleTimeOfDayCLI(t *testing.T) {
	e := newTestEnv(t)
	alexDir := t.TempDir()
	e.login("Alex", "")
	var ws store.Workspace
	if err := json.Unmarshal([]byte(e.ok(alexDir, "workspace", "create", "SchedWS", "--json")), &ws); err != nil {
		t.Fatal(err)
	}
	e.ok(alexDir, "join", e.url+"/w/"+ws.ID, "--name", "Alex", "--emoji", "🧑", "--account")

	// Adding a daily schedule with --at 9:30 canonicalizes to 09:30 and displays "at 09:30 PST".
	addOut := e.ok(alexDir, "schedule", "add", "Standup", "--daily", "--at", "9:30")
	if !strings.Contains(addOut, "daily at 09:30 PST") {
		t.Errorf("schedule add --at = %q, want 'daily at 09:30 PST'", addOut)
	}
	lsOut := e.ok(alexDir, "schedule", "list")
	if !strings.Contains(lsOut, "daily at 09:30 PST") {
		t.Errorf("schedule list = %q, want 'daily at 09:30 PST'", lsOut)
	}

	// Editing with --at 14:15 and --weekly fri updates time_of_day and cadence.
	editOut := e.ok(alexDir, "schedule", "edit", "1", "--weekly", "fri", "--at", "14:15")
	if !strings.Contains(editOut, "weekly on fri at 14:15 PST") {
		t.Errorf("schedule edit --at = %q, want 'weekly on fri at 14:15 PST'", editOut)
	}

	// Resetting with --at "" clears time_of_day back to midnight (no "at ... PST").
	clearOut := e.ok(alexDir, "schedule", "edit", "1", "--at", "")
	if strings.Contains(clearOut, "PST") {
		t.Errorf("schedule edit --at '' = %q, should omit PST suffix", clearOut)
	}

	// Hourly with --at and invalid --at formats fail.
	if _, errOut, code := e.run(alexDir, "schedule", "add", "BadHourly", "--hourly", "--at", "09:30"); code == 0 || !strings.Contains(errOut, "time_of_day") {
		t.Errorf("hourly with --at: exit %d %q", code, errOut)
	}
	if _, errOut, code := e.run(alexDir, "schedule", "add", "BadTime", "--daily", "--at", "25:00"); code == 0 || !strings.Contains(errOut, "HH:MM") {
		t.Errorf("invalid --at: exit %d %q", code, errOut)
	}
}
