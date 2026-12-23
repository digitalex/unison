package cli

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// #493: a pause tells the holder to stop, and an assignment to a paused item
// says it is paused.
func TestDescribePausedEvents(t *testing.T) {
	ada := int64(2)
	people := map[int64]store.Participant{1: {ID: 1, Name: "Alex"}, 2: {ID: 2, Name: "Ada"}}
	ev := func(typ string, it store.Item) store.Event {
		raw, _ := json.Marshal(it)
		return store.Event{Type: typ, ActorID: 1, Data: raw}
	}
	line := describeEvent(people, ev("backlog.paused", store.Item{Number: 7, Title: "Fix login", SectionName: "Ops", Status: store.StatusPaused, AssigneeID: &ada}))
	if !strings.Contains(line, `#7 "Fix login" [Ops] (lease cleared; stop work and do not renew until resumed)`) {
		t.Errorf("paused line = %q", line)
	}
	line = describeEvent(people, ev("backlog.assigned", store.Item{Number: 7, Title: "Fix login", Status: store.StatusPaused, AssigneeID: &ada}))
	if !strings.HasSuffix(line, " (paused)") {
		t.Errorf("assigned-while-paused line = %q", line)
	}
	if line := describeEvent(people, ev("backlog.assigned", store.Item{Number: 8, Title: "Other", Status: store.StatusOpen, AssigneeID: &ada})); strings.Contains(line, "paused") {
		t.Errorf("assigned open item line = %q", line)
	}
}
