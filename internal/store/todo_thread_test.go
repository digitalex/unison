package store

import (
	"context"
	"testing"
)

// Completing an item-linked TODO by hand posts one line in the item's thread,
// in the same transaction; unlinked TODOs and automatic closes stay silent
// (#477).
func TestDoneTodoPostsInItemThread(t *testing.T) {
	f := newActionFixture(t)
	ctx := context.Background()
	thread := func(itemID int64) []Message {
		t.Helper()
		list, err := f.s.ListComments(ctx, f.ws.ID, itemID)
		if err != nil {
			t.Fatal(err)
		}
		return list
	}

	it, _, _ := f.s.AddItem(ctx, f.wren, "Roll out billing", "", 0)
	f.s.PostItemComment(ctx, f.wren, it.ID, "Ready for a go/no-go.", false)
	id := it.ID
	ask, _, err := f.s.CreateTodo(ctx, f.wren, TodoInput{Title: "OK to merge?", AssigneeID: f.alex.ID, ItemID: &id})
	if err != nil {
		t.Fatal(err)
	}
	_, evs, err := f.s.DoneTodo(ctx, f.alex, ask.ID, "Yes, after the freeze")
	if err != nil {
		t.Fatal(err)
	}
	msgs := thread(it.ID)
	if len(msgs) != 2 {
		t.Fatalf("thread has %d messages, want 2: %+v", len(msgs), msgs)
	}
	got := msgs[1]
	if got.Body != "✅ OK to merge?: Yes, after the freeze" || got.AuthorID != f.alex.ID || got.ParentID == nil || *got.ParentID != msgs[0].ID {
		t.Errorf("thread reply = %+v", got)
	}
	var types []string
	for _, e := range evs {
		types = append(types, e.Type)
	}
	if len(types) != 2 || types[0] != "todo.done" || types[1] != "message.created" {
		t.Errorf("events = %v, want [todo.done message.created]", types)
	}

	// Without a note: just the title. A first post starts the thread.
	it2, _, _ := f.s.AddItem(ctx, f.wren, "Quiet item", "", 0)
	id2 := it2.ID
	ask2, _, _ := f.s.CreateTodo(ctx, f.wren, TodoInput{Title: "Approve DNS", AssigneeID: f.alex.ID, ItemID: &id2})
	f.s.DoneTodo(ctx, f.alex, ask2.ID, "")
	if msgs := thread(it2.ID); len(msgs) != 1 || msgs[0].Body != "✅ Approve DNS" || msgs[0].ParentID != nil {
		t.Errorf("thread after a note-less done = %+v", msgs)
	}

	// No linked item: nothing posted anywhere.
	loose, _, _ := f.s.CreateTodo(ctx, f.wren, TodoInput{Title: "Rotate keys", AssigneeID: f.alex.ID})
	if _, evs, _ := f.s.DoneTodo(ctx, f.alex, loose.ID, "done"); len(evs) != 1 {
		t.Errorf("unlinked TODO done recorded %d events, want 1", len(evs))
	}

	// Auto-closes post nothing: the item closing, or the PR merging.
	it3, _, _ := f.s.AddItem(ctx, f.wren, "Auto item", "", 0)
	id3 := it3.ID
	f.s.CreateTodo(ctx, f.wren, TodoInput{Title: "Closed with item", AssigneeID: f.alex.ID, ItemID: &id3})
	f.s.CreateTodo(ctx, f.wren, TodoInput{Title: "Closed with PR", AssigneeID: f.alex.ID, ItemID: &id3, PRURL: "https://github.com/acme/app/pull/9"})
	if _, err := f.s.AutoClosePRTodos(ctx, f.ws.ID, "https://github.com/acme/app/pull/9", "Auto-closed: PR merged"); err != nil {
		t.Fatal(err)
	}
	if _, _, err := f.s.CloseItem(ctx, f.wren, it3.ID, "shipped"); err != nil {
		t.Fatal(err)
	}
	if msgs := thread(it3.ID); len(msgs) != 0 {
		t.Errorf("auto-closed TODOs posted %+v", msgs)
	}
}

func TestTodoDoneMessage(t *testing.T) {
	for _, tc := range []struct{ title, choice, note, want string }{
		{"OK to merge?", "", "", "✅ OK to merge?"},
		{"OK to merge?", "", "yes", "✅ OK to merge?: yes"},
		{"Pick a DB", "Postgres", "", "✅ Pick a DB → Postgres"},
		{"Pick a DB", "Postgres", "Postgres", "✅ Pick a DB → Postgres"},
		{"Pick a DB", "Postgres", "for JSONB", "✅ Pick a DB → Postgres: for JSONB"},
	} {
		if got := todoDoneMessage(tc.title, tc.choice, tc.note); got != tc.want {
			t.Errorf("todoDoneMessage(%q, %q, %q) = %q, want %q", tc.title, tc.choice, tc.note, got, tc.want)
		}
	}
}
