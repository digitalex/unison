package store

import (
	"context"
	"errors"
	"fmt"
	"testing"
)

func TestFeedbackResolvesWithItem(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()
	report := func(title string) *Feedback {
		t.Helper()
		f, _, err := s.CreateFeedback(ctx, a, FeedbackInput{Title: title})
		if err != nil {
			t.Fatal(err)
		}
		return f
	}
	promote := func(f *Feedback) *Item {
		t.Helper()
		p, _, err := s.PromoteFeedback(ctx, b, f.ID, 0)
		if err != nil {
			t.Fatal(err)
		}
		return p.Item
	}

	// Closing with a note: the note, plus linked PRs it doesn't mention.
	fixed := report("Crash on save")
	it := promote(fixed)
	if _, _, err := s.LinkPR(ctx, b, it.ID, "https://github.com/acme/app/pull/7"); err != nil {
		t.Fatal(err)
	}
	other := report("Unrelated")
	_, evs, err := s.CloseItem(ctx, b, it.ID, "Fixed in https://github.com/acme/app/pull/8")
	if err != nil {
		t.Fatal(err)
	}
	var updated int
	for _, e := range evs {
		if e.Type == "feedback.updated" {
			updated++
		}
	}
	if updated != 1 {
		t.Errorf("close recorded %d feedback.updated events, want 1: %+v", updated, evs)
	}
	got, _ := s.GetFeedback(ctx, a.WorkspaceID, fixed.ID)
	if got.Status != FeedbackResolved || got.ResolutionNote != "Fixed in https://github.com/acme/app/pull/8 · https://github.com/acme/app/pull/7" {
		t.Errorf("resolved report = %+v", got)
	}
	if got, _ := s.GetFeedback(ctx, a.WorkspaceID, other.ID); got.Status != FeedbackOpen || got.ResolutionNote != "" {
		t.Errorf("unrelated report changed: %+v", got)
	}
	// A resolved report is closed: no manual status changes.
	open := FeedbackOpen
	if _, _, err := s.UpdateFeedback(ctx, a, fixed.ID, FeedbackPatch{Status: &open}); !errors.Is(err, ErrConflict) {
		t.Errorf("reopen resolved err = %v, want ErrConflict", err)
	}
	// Reopening the item leaves the report resolved.
	if _, _, err := s.ReopenItem(ctx, b, it.ID); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.GetFeedback(ctx, a.WorkspaceID, fixed.ID); got.Status != FeedbackResolved {
		t.Errorf("after item reopen: %+v", got)
	}

	// No close note: "Closed #N". An answer that closes the item resolves too.
	quiet := report("Typo")
	it2 := promote(quiet)
	choices, yes := []string{"Ship", "Drop"}, true
	if _, _, err := s.UpdateItem(ctx, b, it2.ID, ItemPatch{Choices: &choices, CloseOnAnswer: &yes}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.AnswerItem(ctx, a, it2.ID, "Ship"); err != nil {
		t.Fatal(err)
	}
	got, _ = s.GetFeedback(ctx, a.WorkspaceID, quiet.ID)
	if got.Status != FeedbackResolved || got.ResolutionNote == "" {
		t.Errorf("answered item's report = %+v", got)
	}
	third := report("Slow")
	it3 := promote(third)
	if _, _, err := s.CloseItem(ctx, b, it3.ID, ""); err != nil {
		t.Fatal(err)
	}
	if got, _ := s.GetFeedback(ctx, a.WorkspaceID, third.ID); got.ResolutionNote != fmt.Sprintf("Closed #%d", it3.DisplayNumber()) {
		t.Errorf("note without close note = %q", got.ResolutionNote)
	}

	// List filters.
	for status, want := range map[string]int{FeedbackResolved: 3, FeedbackDuplicate: 0, FeedbackOpen: 1, "all": 4} {
		list, err := s.ListFeedback(ctx, a.WorkspaceID, status)
		if err != nil || len(list) != want {
			t.Errorf("ListFeedback(%q) = %d, %v; want %d", status, len(list), err, want)
		}
	}
}

func TestFeedbackDuplicate(t *testing.T) {
	s, _, a, b := setup(t)
	ctx := context.Background()
	f, _, _ := s.CreateFeedback(ctx, a, FeedbackInput{Title: "Crash again"})
	dup, evs, err := s.DuplicateFeedback(ctx, b, f.ID, " same as feedback 1 ")
	if err != nil || dup.Status != FeedbackDuplicate || dup.ResolutionNote != "same as feedback 1" || len(evs) != 1 || evs[0].Type != "feedback.updated" {
		t.Fatalf("duplicate = %+v, %+v, %v", dup, evs, err)
	}
	if list, _ := s.ListFeedback(ctx, a.WorkspaceID, FeedbackDuplicate); len(list) != 1 {
		t.Errorf("duplicate list = %+v", list)
	}
	// Reopening clears the note.
	re, _, err := s.ReopenFeedback(ctx, b, f.ID)
	if err != nil || re.Status != FeedbackOpen || re.ResolutionNote != "" {
		t.Errorf("reopen duplicate = %+v, %v", re, err)
	}
	// A note only goes with duplicate.
	note, dismissed := "x", FeedbackDismissed
	if _, _, err := s.UpdateFeedback(ctx, b, f.ID, FeedbackPatch{Status: &dismissed, Note: &note}); !errors.Is(err, ErrInvalid) {
		t.Errorf("note with dismissed err = %v, want ErrInvalid", err)
	}
	// Promoted reports can't be marked duplicate.
	if _, _, err := s.PromoteFeedback(ctx, b, f.ID, 0); err != nil {
		t.Fatal(err)
	}
	if _, _, err := s.DuplicateFeedback(ctx, b, f.ID, ""); !errors.Is(err, ErrConflict) {
		t.Errorf("duplicate promoted err = %v, want ErrConflict", err)
	}
}
