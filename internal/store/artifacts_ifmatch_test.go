package store

import (
	"context"
	"errors"
	"testing"
)

// Conditional artifact updates (#456): IfMatch carries the SHA-256 values an
// update may replace; anything else is ErrPreconditionFailed and writes
// nothing.
func TestArtifactUpdateIfMatch(t *testing.T) {
	s, _, ada, bob := setup(t)
	ctx := context.Background()
	v1, _, err := s.AddArtifact(ctx, ada, ArtifactInput{Name: "doc.md", Data: []byte("v1")})
	if err != nil {
		t.Fatal(err)
	}
	if v1.ETag != `"`+v1.SHA256+`"` || v1.ETag != ArtifactETag(v1.SHA256) {
		t.Fatalf("ETag = %q, want quoted SHA-256 %q", v1.ETag, v1.SHA256)
	}
	data := func(s string) *[]byte { b := []byte(s); return &b }
	title := func(s string) *string { return &s }

	// Matching tag: applies.
	v2, evs, err := s.UpdateArtifact(ctx, bob, "doc.md", ArtifactPatch{Data: data("v2"), IfMatch: []string{v1.SHA256}})
	if err != nil || v2.Version != 2 || len(evs) != 1 {
		t.Fatalf("matching If-Match: %+v, %d events, %v", v2, len(evs), err)
	}

	// Ada still holds v1's tag: her content and metadata updates both fail,
	// and nothing changes.
	for name, p := range map[string]ArtifactPatch{
		"stale content":  {Data: data("ada's v2"), IfMatch: []string{v1.SHA256}},
		"stale metadata": {Title: title("Renamed"), IfMatch: []string{v1.SHA256}},
		"empty list":     {Data: data("x"), IfMatch: []string{}},
	} {
		got, evs, err := s.UpdateArtifact(ctx, ada, "doc.md", p)
		if !errors.Is(err, ErrPreconditionFailed) || got != nil || len(evs) != 0 {
			t.Errorf("%s: (%v, %d events, %v), want ErrPreconditionFailed", name, got, len(evs), err)
		}
	}
	if cur, _ := s.GetArtifactMeta(ctx, ada.WorkspaceID, "doc.md"); cur.Version != 2 || cur.SHA256 != v2.SHA256 || cur.Title != v2.Title {
		t.Fatalf("failed preconditions changed the artifact: %+v", cur)
	}

	// Any listed tag, or *, matches; no IfMatch stays unconditional.
	for name, p := range map[string]ArtifactPatch{
		"list":          {Title: title("A"), IfMatch: []string{"deadbeef", v2.SHA256}},
		"wildcard":      {Title: title("B"), IfMatch: []string{"*"}},
		"unconditional": {Title: title("C")},
	} {
		if _, _, err := s.UpdateArtifact(ctx, ada, "doc.md", p); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}

	// A missing artifact is still not found, not a failed precondition.
	if _, _, err := s.UpdateArtifact(ctx, ada, "nope.md", ArtifactPatch{Title: title("x"), IfMatch: []string{"*"}}); !errors.Is(err, ErrNotFound) {
		t.Errorf("missing artifact: %v, want ErrNotFound", err)
	}
}
