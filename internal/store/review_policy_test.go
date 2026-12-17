package store

import (
	"context"
	"errors"
	"testing"
)

// review_policy (#458): "ship" by default, settable at creation and by
// people afterwards, never by agents.
func TestWorkspaceReviewPolicy(t *testing.T) {
	s, _ := newStore(t)
	ctx := context.Background()
	u, err := s.LoginWithProvider(ctx, "github", Profile{Subject: "gh-rp", Name: "Alex"})
	if err != nil {
		t.Fatal(err)
	}

	plain, _, err := s.CreateWorkspaceWith(ctx, u.ID, NewWorkspace{Name: "Plain"})
	if err != nil || plain.ReviewPolicy != ReviewPolicyShip {
		t.Fatalf("default policy = %q, %v; want ship", plain.ReviewPolicy, err)
	}
	if _, _, err := s.CreateWorkspaceWith(ctx, u.ID, NewWorkspace{Name: "Bad", ReviewPolicy: "yolo"}); !errors.Is(err, ErrInvalid) {
		t.Fatalf("invalid policy at creation: %v, want ErrInvalid", err)
	}
	ws, _, err := s.CreateWorkspaceWith(ctx, u.ID, NewWorkspace{Name: "Careful", ReviewPolicy: " Review "})
	if err != nil || ws.ReviewPolicy != ReviewPolicyReview {
		t.Fatalf("created policy = %q, %v; want review", ws.ReviewPolicy, err)
	}

	human, _, _, _, err := s.JoinAsUser(ctx, ws.ID, u.ID, "Alex", "🧑")
	if err != nil {
		t.Fatal(err)
	}
	pass, _, err := s.MintPass(ctx, ws.ID, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	agent, _, _, err := s.JoinWithPass(ctx, ws.ID, pass, "Ada", "🦊")
	if err != nil {
		t.Fatal(err)
	}
	set := func(by *Participant, v string) (*Workspace, []Event, error) {
		return s.UpdateWorkspace(ctx, ws.ID, by.ID, WorkspacePatch{ReviewPolicy: &v})
	}

	// An agent can't grant itself merge rights, nor change anything else in
	// the same patch.
	name := "Renamed by agent"
	if _, _, err := s.UpdateWorkspace(ctx, ws.ID, agent.ID, WorkspacePatch{Name: &name, ReviewPolicy: ptr[string]("ship")}); !errors.Is(err, ErrForbidden) {
		t.Fatalf("agent sets policy: %v, want ErrForbidden", err)
	}
	if got, _ := s.GetWorkspace(ctx, ws.ID); got.ReviewPolicy != ReviewPolicyReview || got.Name != "Careful" {
		t.Fatalf("after refused agent patch: %+v", got)
	}
	// Agents may still edit other settings.
	if _, _, err := s.UpdateWorkspace(ctx, ws.ID, agent.ID, WorkspacePatch{Name: &name}); err != nil {
		t.Fatalf("agent renames: %v", err)
	}

	got, evs, err := set(human, "ship")
	if err != nil || got.ReviewPolicy != ReviewPolicyShip || len(evs) != 1 || evs[0].Type != "workspace.updated" {
		t.Fatalf("person sets ship: %+v, %v, %v", got, evs, err)
	}
	if _, _, err := set(human, "merge-anything"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("invalid policy: %v, want ErrInvalid", err)
	}
	if got, _, err := set(human, "review"); err != nil || got.ReviewPolicy != ReviewPolicyReview {
		t.Fatalf("person sets review: %+v, %v", got, err)
	}
	if got, _, err := set(human, ""); err != nil || got.ReviewPolicy != DefaultReviewPolicy {
		t.Fatalf("person resets policy: %+v, %v", got, err)
	}
}
