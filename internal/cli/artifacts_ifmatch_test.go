package cli

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// `artifact save` and `show` print the ETag; `artifact update --if-match`
// refuses to overwrite a version newer than the one read (#456).
func TestArtifactUpdateIfMatchCLI(t *testing.T) {
	e := newTestEnv(t)
	alexDir, adaDir := t.TempDir(), t.TempDir()
	e.login("Alex", "")
	var ws store.Workspace
	if err := json.Unmarshal([]byte(e.ok(alexDir, "workspace", "create", "Docs", "--json")), &ws); err != nil {
		t.Fatal(err)
	}
	invite := e.url + "/w/" + ws.ID
	e.ok(alexDir, "join", invite, "--name", "Alex", "--account")
	e.ok(adaDir, "join", invite, "--pass", e.passFor(alexDir), "--name", "Ada")

	write := func(dir, body string) string {
		p := filepath.Join(dir, "doc.md")
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
		return p
	}
	e.ok(adaDir, "artifact", "add", write(adaDir, "v1\n"))

	// Both read v1.
	var saved struct {
		Path  string `json:"path"`
		Bytes int    `json:"bytes"`
		ETag  string `json:"etag"`
	}
	if err := json.Unmarshal([]byte(e.ok(adaDir, "artifact", "save", "doc.md", filepath.Join(adaDir, "doc.md"), "--json")), &saved); err != nil {
		t.Fatal(err)
	}
	alexOut := e.ok(alexDir, "artifact", "save", "doc.md", filepath.Join(alexDir, "doc.md"))
	if saved.ETag == "" || saved.Bytes != 3 || !strings.Contains(alexOut, "ETag "+saved.ETag) {
		t.Fatalf("save: json %+v, text %q", saved, alexOut)
	}
	if show := e.ok(alexDir, "artifact", "show", "doc.md"); !strings.Contains(show, "ETag      "+saved.ETag) {
		t.Fatalf("show lacks ETag %s:\n%s", saved.ETag, show)
	}

	// Alex updates first (quoted tag, as printed).
	if out := e.ok(alexDir, "artifact", "update", "doc.md", write(alexDir, "alex v2\n"), "--if-match", saved.ETag); !strings.Contains(out, "(v2)") {
		t.Fatalf("alex conditional update = %q", out)
	}

	// Ada's update from the stale v1 fails, for content and metadata, with
	// the tag quoted or bare, and leaves Alex's version in place.
	bare := strings.Trim(saved.ETag, `"`)
	for _, args := range [][]string{
		{"artifact", "update", "doc.md", write(adaDir, "ada v2\n"), "--if-match", saved.ETag},
		{"artifact", "update", "doc.md", "--title", "Ada's", "--if-match", bare},
	} {
		if _, errOut, code := e.run(adaDir, args...); code == 0 || !strings.Contains(errOut, "has changed") {
			t.Errorf("%v = %d %q, want precondition failure", args, code, errOut)
		}
	}

	// An empty --if-match (an unset $ETAG) is a usage error, not a blind write.
	if _, errOut, code := e.run(adaDir, "artifact", "update", "doc.md", write(adaDir, "oops\n"), "--if-match", " "); code == 0 || !strings.Contains(errOut, "--if-match") {
		t.Errorf("empty --if-match = %d %q, want usage error", code, errOut)
	}
	if got := e.ok(adaDir, "artifact", "save", "doc.md", "-"); got != "alex v2\n" {
		t.Fatalf("content after failed updates = %q, want Alex's", got)
	}

	// Re-reading gives Ada the current tag, and her update goes through;
	// --json shows the new etag.
	var cur store.Artifact
	if err := json.Unmarshal([]byte(e.ok(adaDir, "artifact", "show", "doc.md", "--json")), &cur); err != nil {
		t.Fatal(err)
	}
	var upd store.Artifact
	if err := json.Unmarshal([]byte(e.ok(adaDir, "artifact", "update", "doc.md", "--title", "Merged", "--if-match", cur.ETag, "--json")), &upd); err != nil {
		t.Fatal(err)
	}
	if upd.Title != "Merged" || upd.Version != 3 || upd.ETag != cur.ETag {
		t.Fatalf("update after re-read = %+v", upd)
	}
}
