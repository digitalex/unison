package concern

import (
	"context"
	"testing"
	"time"

	"github.com/digitalex/unison/internal/store"
	"github.com/digitalex/unison/internal/store/storetest"
)

// The events the store records when an item returns to the open queue wake
// another agent's `wait --mentions` (#457). This drives the real store so the
// payloads are the ones the server would send, not hand-built items.
func TestRequeuedItemsWakeMentionsWaiters(t *testing.T) {
	s, err := store.Open(storetest.DSN(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { s.Close() })
	now := time.Date(2026, 1, 1, 0, 0, 0, 0, time.UTC)
	s.SetClock(func() time.Time { return now })
	ctx := context.Background()
	ws, _, err := s.CreateWorkspace(ctx, "Unison", "", "")
	if err != nil {
		t.Fatal(err)
	}
	join := func(name string) *store.Participant {
		p, _, _, err := s.Join(ctx, ws.ID, name, "")
		if err != nil {
			t.Fatal(err)
		}
		return p
	}
	alex, worker, idle := join("Alex"), join("Worker"), join("Idle")
	waiter := &Filter{Me: idle, MentionsOnly: true}
	wakes := func(step string, evs []store.Event, err error) {
		t.Helper()
		if err != nil {
			t.Fatalf("%s: %v", step, err)
		}
		if len(evs) == 0 || !waiter.Concerns(evs[len(evs)-1]) {
			t.Errorf("%s: events %v do not wake an idle --mentions waiter", step, evs)
		}
	}
	must := func(_ *store.Item, _ []store.Event, err error) {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
	}

	it, _, err := s.AddItem(ctx, alex, "task", "", 0)
	if err != nil {
		t.Fatal(err)
	}

	must(s.StartItem(ctx, worker, it.ID))
	_, evs, err := s.ReleaseItem(ctx, worker, it.ID)
	wakes("released", evs, err)

	must(s.StartItem(ctx, worker, it.ID))
	now = now.Add(store.LeaseDuration + time.Second)
	evs, err = s.ExpireLeases(ctx)
	wakes("lease expired", evs, err)

	must(s.AssignItem(ctx, alex, it.ID, worker.ID))
	_, evs, err = s.AssignItem(ctx, alex, it.ID, 0)
	wakes("unassigned", evs, err)

	must(s.CloseItem(ctx, worker, it.ID, "done"))
	_, evs, err = s.ReopenItem(ctx, alex, it.ID)
	wakes("reopened", evs, err)

	// Unassigning an in-progress item leaves it in progress: not claimable.
	must(s.StartItem(ctx, worker, it.ID))
	_, evs, err = s.AssignItem(ctx, alex, it.ID, 0)
	if err != nil {
		t.Fatal(err)
	}
	if len(evs) == 0 || waiter.Concerns(evs[len(evs)-1]) {
		t.Errorf("unassigning an in-progress item woke the waiter: %v", evs)
	}
}
