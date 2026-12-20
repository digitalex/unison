package store

import (
	"context"
	"testing"
)

func TestMessageDetails(t *testing.T) {
	s, _, a, _ := setup(t)
	ctx := context.Background()
	m, _, err := s.Post(ctx, a, NewMessage{Body: "Tests pass", Details: "  ok  pkg/a\n ok  pkg/b  "})
	if err != nil || m.Details != "ok  pkg/a\n ok  pkg/b" {
		t.Fatalf("post = %+v, %v", m, err)
	}
	if got, err := s.GetMessage(ctx, a.WorkspaceID, m.ID); err != nil || got.Details != m.Details {
		t.Errorf("get = %+v, %v", got, err)
	}
	plain, _, _ := s.Post(ctx, a, NewMessage{Body: "No details"})
	if plain.Details != "" {
		t.Errorf("plain details = %q", plain.Details)
	}

	it, _, _ := s.AddItem(ctx, a, "Billing", "", 0)
	c, _, err := s.PostItemCommentDetails(ctx, a, it.ID, "Root cause found", "stack trace…", false)
	if err != nil || c.Details != "stack trace…" {
		t.Fatalf("item comment = %+v, %v", c, err)
	}
	thread, _ := s.ItemMessages(ctx, a.WorkspaceID, it.ID)
	if len(thread) != 1 || thread[0].Details != "stack trace…" {
		t.Errorf("item thread = %+v", thread)
	}

	idea, _, _ := s.AddIdea(ctx, a, "Dark mode", "")
	ic, _, err := s.AddIdeaCommentDetails(ctx, a, idea.ID, "Mockups", "| a | b |")
	if err != nil || ic.Details != "| a | b |" {
		t.Fatalf("idea comment = %+v, %v", ic, err)
	}
	if list, _ := s.ListIdeaComments(ctx, a.WorkspaceID, idea.ID); len(list) != 1 || list[0].Details != "| a | b |" {
		t.Errorf("idea comments = %+v", list)
	}
}
