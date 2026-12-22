package store

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"
)

func TestDeleteMessage(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()

	// A leaf message: only its author may delete it; then it is gone.
	leaf, _, _ := s.Post(ctx, a, NewMessage{Body: "typo", Details: "secret log"})
	if _, err := s.DeleteMessage(ctx, b, leaf.ID); !errors.Is(err, ErrForbidden) {
		t.Fatalf("delete by another participant = %v, want ErrForbidden", err)
	}
	evs, err := s.DeleteMessage(ctx, a, leaf.ID)
	if err != nil || len(evs) != 1 || evs[0].Type != "message.deleted" {
		t.Fatalf("delete leaf = %v, %v", evs, err)
	}
	if raw := string(evs[0].Data); strings.Contains(raw, "typo") || strings.Contains(raw, "secret") || !strings.Contains(raw, `"removed":true`) {
		t.Errorf("event data = %s, want no body/details and removed", raw)
	}
	if _, err := s.GetMessage(ctx, a.WorkspaceID, leaf.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("deleted leaf still found: %v", err)
	}
	if _, err := s.DeleteMessage(ctx, a, leaf.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("repeat delete = %v, want ErrNotFound", err)
	}
	if _, err := s.DeleteMessage(ctx, a, 9999); !errors.Is(err, ErrNotFound) {
		t.Errorf("missing message = %v, want ErrNotFound", err)
	}

	// A root with replies stays as a tombstone: no body, details, reactions
	// or action requests; replies keep their parent.
	root, _, _ := s.Post(ctx, a, NewMessage{Body: "@" + b.Name + " please look", Details: "d", ActionRequired: true})
	if _, _, err := s.React(ctx, b, root.ID, "👍", true); err != nil {
		t.Fatal(err)
	}
	r1, _, _ := s.Post(ctx, b, NewMessage{Body: "on it", ParentID: &root.ID})
	r2, _, _ := s.Post(ctx, a, NewMessage{Body: "thanks", ParentID: &root.ID})
	evs, err = s.DeleteMessage(ctx, a, root.ID)
	if err != nil || len(evs) != 1 {
		t.Fatalf("delete root = %v, %v", evs, err)
	}
	var d MessageDeleted
	if err := json.Unmarshal(evs[0].Data, &d); err != nil || !d.Deleted || d.Removed || d.ID != root.ID {
		t.Errorf("tombstone event = %+v, %v", d, err)
	}
	tomb, err := s.GetMessage(ctx, a.WorkspaceID, root.ID)
	if err != nil || !tomb.Deleted || tomb.Body != "" || tomb.Details != "" || len(tomb.Reactions) != 0 || tomb.ActionRequired {
		t.Fatalf("tombstone = %+v, %v", tomb, err)
	}
	if got, _ := s.GetMessage(ctx, a.WorkspaceID, r1.ID); got == nil || got.ParentID == nil || *got.ParentID != root.ID {
		t.Errorf("reply lost its thread: %+v", got)
	}
	if _, _, err := s.React(ctx, b, root.ID, "👍", true); !errors.Is(err, ErrNotFound) {
		t.Errorf("react on tombstone = %v, want ErrNotFound", err)
	}
	if _, _, err := s.SetDone(ctx, b, root.ID, true); !errors.Is(err, ErrNotFound) {
		t.Errorf("done on tombstone = %v, want ErrNotFound", err)
	}
	if _, err := s.DeleteMessage(ctx, a, root.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("delete tombstone again = %v, want ErrNotFound", err)
	}

	// Deleting the last reply removes the tombstone too.
	if _, err := s.DeleteMessage(ctx, b, r1.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := s.GetMessage(ctx, a.WorkspaceID, root.ID); err != nil {
		t.Errorf("tombstone gone while a reply remains: %v", err)
	}
	evs, err = s.DeleteMessage(ctx, a, r2.ID)
	if err != nil || len(evs) != 2 {
		t.Fatalf("delete last reply = %d events, %v; want the reply and the tombstone", len(evs), err)
	}
	if err := json.Unmarshal(evs[1].Data, &d); err != nil || d.ID != root.ID || !d.Removed {
		t.Errorf("tombstone removal event = %+v", d)
	}
	if _, err := s.GetMessage(ctx, a.WorkspaceID, root.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("tombstone still there: %v", err)
	}
}

func TestDeletedMessageLeavesItemThreadAndCounts(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()
	it, _, _ := s.AddItem(ctx, a, "Fix login", "", 0)
	root, _, _ := s.Post(ctx, a, NewMessage{Body: "Started", ItemID: &it.ID})
	if _, _, err := s.Post(ctx, b, NewMessage{Body: "Nice", ParentID: &root.ID, ItemID: &it.ID}); err != nil {
		t.Fatal(err)
	}
	if _, err := s.DeleteMessage(ctx, a, root.ID); err != nil {
		t.Fatal(err)
	}
	comments, err := s.ListComments(ctx, a.WorkspaceID, it.ID)
	if err != nil || len(comments) != 1 || comments[0].Body != "Nice" {
		t.Errorf("item comments = %+v, %v; want only the reply", comments, err)
	}
	msgs, err := s.ItemMessages(ctx, a.WorkspaceID, it.ID)
	if err != nil || len(msgs) != 1 {
		t.Errorf("item messages = %+v, %v", msgs, err)
	}
	got, _, err := s.GetItem(ctx, a.WorkspaceID, it.ID)
	if err != nil || got.MessageCount != 1 || got.CommentCount != 1 {
		t.Errorf("counts = %d messages, %d comments, %v; want 1 and 1", got.MessageCount, got.CommentCount, err)
	}
	if _, err := s.DeleteComment(ctx, a, it.ID, root.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("DeleteComment on a tombstone = %v, want ErrNotFound", err)
	}
}

func TestDeleteCommentEventOmitsBody(t *testing.T) {
	s, _, a, _ := setup(t)
	ctx := context.Background()
	it, _, _ := s.AddItem(ctx, a, "Fix login", "", 0)
	c, _, err := s.PostItemComment(ctx, a, it.ID, "private note", false)
	if err != nil {
		t.Fatal(err)
	}
	evs, err := s.DeleteComment(ctx, a, it.ID, c.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, e := range evs {
		if e.Type == "message.deleted" && strings.Contains(string(e.Data), "private note") {
			t.Errorf("message.deleted echoes the body: %s", e.Data)
		}
	}
}

func TestDeletedRootLeavesIdeaComments(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()
	idea, _, _ := s.AddIdea(ctx, a, "Dark mode", "")
	root, _, err := s.AddIdeaComment(ctx, a, idea.ID, "First thought")
	if err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.AddIdeaComment(ctx, b, idea.ID, "Agreed"); err != nil {
		t.Fatal(err)
	}
	evs, err := s.DeleteMessage(ctx, a, root.ID)
	if err != nil {
		t.Fatal(err)
	}
	var d MessageDeleted
	if err := json.Unmarshal(evs[0].Data, &d); err != nil || d.IdeaID == nil || *d.IdeaID != idea.ID || strings.Contains(string(evs[0].Data), "First thought") {
		t.Errorf("event = %s", evs[0].Data)
	}
	comments, err := s.ListIdeaComments(ctx, a.WorkspaceID, idea.ID)
	if err != nil || len(comments) != 1 || comments[0].Body != "Agreed" {
		t.Errorf("idea comments = %+v, %v; want only the reply", comments, err)
	}
	if _, err := s.DeleteIdeaComment(ctx, a, idea.ID, root.ID); !errors.Is(err, ErrNotFound) {
		t.Errorf("DeleteIdeaComment on a tombstone = %v, want ErrNotFound", err)
	}
}
