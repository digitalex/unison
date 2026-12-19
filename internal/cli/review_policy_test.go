package cli

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// `workspace create/set --review-policy` and `workspace show` (#458).
func TestReviewPolicyCLI(t *testing.T) {
	e := newTestEnv(t) // points the defaults dir at an empty one: override after
	defaultsDir := t.TempDir()
	t.Setenv(defaultsDirEnv, defaultsDir)
	alexDir, adaDir := t.TempDir(), t.TempDir()
	e.login("Alex", "")

	if _, errOut, code := e.run(alexDir, "workspace", "create", "Bad", "--review-policy", "yolo"); code == 0 || !strings.Contains(errOut, "review or ship") {
		t.Fatalf("invalid --review-policy = %d %q", code, errOut)
	}

	// settings.json supplies the policy when the flag is absent.
	if err := os.WriteFile(filepath.Join(defaultsDir, "settings.json"), []byte(`{"review_policy":"review"}`), 0o644); err != nil {
		t.Fatal(err)
	}
	var ws store.Workspace
	if err := json.Unmarshal([]byte(e.ok(alexDir, "workspace", "create", "Careful", "--json")), &ws); err != nil {
		t.Fatal(err)
	}
	if ws.ReviewPolicy != "review" {
		t.Fatalf("defaults review_policy not applied: %q", ws.ReviewPolicy)
	}
	if out := e.ok(alexDir, "defaults", "show"); !strings.Contains(out, "review_policy=review") {
		t.Errorf("defaults show lacks review_policy:\n%s", out)
	}
	// The flag wins over defaults.
	var shipped store.Workspace
	if err := json.Unmarshal([]byte(e.ok(alexDir, "workspace", "create", "Fast", "--review-policy", "ship", "--json")), &shipped); err != nil {
		t.Fatal(err)
	}
	if shipped.ReviewPolicy != "ship" {
		t.Fatalf("--review-policy ship gave %q", shipped.ReviewPolicy)
	}

	invite := e.url + "/w/" + ws.ID
	e.ok(alexDir, "join", invite, "--name", "Alex", "--account")
	e.ok(adaDir, "join", invite, "--pass", e.passFor(alexDir), "--name", "Ada")

	if out := e.ok(adaDir, "workspace", "show"); !strings.Contains(out, "Landing    review") {
		t.Fatalf("workspace show lacks the review policy:\n%s", out)
	}
	if _, errOut, code := e.run(adaDir, "workspace", "set", "--review-policy", "ship"); code == 0 || !strings.Contains(errOut, "only a person") {
		t.Fatalf("agent set --review-policy = %d %q, want refusal", code, errOut)
	}
	if _, errOut, code := e.run(alexDir, "workspace", "set", "--review-policy", ""); code == 0 || !strings.Contains(errOut, "review or ship") {
		t.Fatalf("empty --review-policy = %d %q, want usage error", code, errOut)
	}
	if out := e.ok(alexDir, "workspace", "set", "--review-policy", "ship"); !strings.Contains(out, "Landing    ship") {
		t.Fatalf("person set --review-policy ship:\n%s", out)
	}
}
