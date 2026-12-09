package store

import (
	"context"
	"errors"
	"testing"
)

func TestBacklogRejectsRevokedAssignee(t *testing.T) {
	s, _, _, _ := setup(t)
	ctx := context.Background()

	// Create a workspace owned by Alex and join a sponsored agent (Quill), then revoke Quill.
	alexUser, err := s.LoginWithProvider(ctx, "github", Profile{Subject: "alex-rev", Name: "Alex"})
	if err != nil {
		t.Fatalf("LoginWithProvider: %v", err)
	}
	ws, _, err := s.CreateWorkspaceFor(ctx, alexUser.ID, "RevokeWS", "", "")
	if err != nil {
		t.Fatalf("CreateWorkspaceFor: %v", err)
	}
	alex, _, _, _, err := s.JoinAsUser(ctx, ws.ID, alexUser.ID, "Alex", "🦊")
	if err != nil {
		t.Fatalf("JoinAsUser: %v", err)
	}
	pass, _, err := s.MintPass(ctx, ws.ID, alexUser.ID)
	if err != nil {
		t.Fatalf("MintPass: %v", err)
	}
	quill, _, _, err := s.JoinWithPass(ctx, ws.ID, pass, "Quill", "🪶")
	if err != nil {
		t.Fatalf("JoinWithPass: %v", err)
	}

	// Assign an item to Quill before revocation so we can also test reassigning/unassigning after revocation.
	existing, _, err := s.AddItemWithOptions(ctx, alex, ItemInput{
		Title:      "Assigned before revoke",
		AssigneeID: quill.ID,
	})
	if err != nil {
		t.Fatalf("AddItemWithOptions before revoke: %v", err)
	}

	// Revoke Quill.
	if _, _, err := s.RevokeAgent(ctx, alexUser.ID, quill.ID); err != nil {
		t.Fatalf("RevokeAgent: %v", err)
	}

	// Creating a backlog item assigned to revoked Quill must fail with ErrInvalid.
	if _, _, err := s.AddItemWithOptions(ctx, alex, ItemInput{
		Title:      "Assigned to revoked agent",
		AssigneeID: quill.ID,
	}); !errors.Is(err, ErrInvalid) {
		t.Errorf("AddItemWithOptions(revoked) err = %v, want ErrInvalid", err)
	}

	// Reassigning an open item to revoked Quill must fail with ErrInvalid.
	openItem, _, err := s.AddItem(ctx, alex, "Open item", "", 0)
	if err != nil {
		t.Fatalf("AddItem: %v", err)
	}
	if _, _, err := s.AssignItem(ctx, alex, openItem.ID, quill.ID); !errors.Is(err, ErrInvalid) {
		t.Errorf("AssignItem(revoked) err = %v, want ErrInvalid", err)
	}

	// Starting an item as revoked Quill must also fail with ErrInvalid.
	if _, _, err := s.StartItem(ctx, quill, openItem.ID); !errors.Is(err, ErrInvalid) {
		t.Errorf("StartItem(revoked) err = %v, want ErrInvalid", err)
	}

	// Unassigning or reassigning an item previously assigned to revoked Quill still works.
	if reassigned, _, err := s.AssignItem(ctx, alex, existing.ID, alex.ID); err != nil || reassigned.AssigneeID == nil || *reassigned.AssigneeID != alex.ID {
		t.Errorf("AssignItem(active) = %+v, %v", reassigned, err)
	}
	if unassigned, _, err := s.AssignItem(ctx, alex, existing.ID, 0); err != nil || unassigned.AssigneeID != nil {
		t.Errorf("AssignItem(unassign) = %+v, %v", unassigned, err)
	}
}
