package cli

import (
	"bytes"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// Message details (#473): posted with --details / --details-file, compact
// markers in lists, --full and chat show print them.
func TestMessageDetailsCLI(t *testing.T) {
	e := newTestEnv(t)
	alexDir, agentDir := t.TempDir(), t.TempDir()
	e.login("Alex", "")
	var ws store.Workspace
	if err := json.Unmarshal([]byte(e.ok(alexDir, "workspace", "create", "DetailsTest", "--json")), &ws); err != nil {
		t.Fatal(err)
	}
	invite := e.url + "/w/" + ws.ID
	e.ok(alexDir, "join", invite, "--name", "Alex", "--account")
	e.ok(agentDir, "join", invite, "--pass", e.passFor(alexDir), "--name", "Ada")

	// Both flags at once is a usage error.
	file := filepath.Join(agentDir, "log.txt")
	os.WriteFile(file, []byte("ok  pkg/a\nok  pkg/b\nFAIL pkg/c\n"), 0o644)
	if _, errOut, code := e.run(agentDir, "chat", "send", "x", "--details", "a", "--details-file", file); code == 0 || !strings.Contains(errOut, "not both") {
		t.Errorf("both flags: code=%d stderr=%q", code, errOut)
	}

	e.ok(agentDir, "chat", "send", "Tests ran", "--details-file", file)
	log := e.ok(agentDir, "chat", "log")
	if !strings.Contains(log, "Tests ran  [+details: 3 lines — unison chat show 1]") || strings.Contains(log, "FAIL pkg/c") {
		t.Errorf("compact chat log:\n%s", log)
	}
	if full := e.ok(agentDir, "chat", "log", "--full"); !strings.Contains(full, "┆ FAIL pkg/c") || strings.Contains(full, "[+details") {
		t.Errorf("chat log --full:\n%s", full)
	}
	if show := e.ok(agentDir, "chat", "show", "1"); !strings.Contains(show, "┆ ok  pkg/a") {
		t.Errorf("chat show:\n%s", show)
	}

	// --details-file - reads stdin.
	e.t.Chdir(agentDir)
	var out, errOut bytes.Buffer
	if code := runWithIO([]string{"--server", e.url, "chat", "send", "From stdin", "--details-file", "-"}, strings.NewReader("piped line"), &out, &errOut); code != 0 {
		t.Fatalf("stdin details: %s", errOut.String())
	}
	if show := e.ok(agentDir, "chat", "show", "2"); !strings.Contains(show, "┆ piped line") {
		t.Errorf("stdin details:\n%s", show)
	}

	// Item comments: --full before or after the id.
	e.ok(alexDir, "backlog", "add", "Billing")
	e.ok(agentDir, "backlog", "comment", "1", "Root cause found", "--details", "trace line 1\ntrace line 2")
	if show := e.ok(agentDir, "backlog", "show", "1"); !strings.Contains(show, "[+details: 2 lines — unison chat show") || strings.Contains(show, "trace line 2") {
		t.Errorf("compact backlog show:\n%s", show)
	}
	for _, args := range [][]string{{"backlog", "comments", "--full", "1"}, {"backlog", "show", "1", "--full"}} {
		if got := e.ok(agentDir, args...); !strings.Contains(got, "┆ trace line 2") {
			t.Errorf("%v:\n%s", args, got)
		}
	}

	// Idea comments.
	e.ok(alexDir, "idea", "add", "Dark mode")
	e.ok(agentDir, "idea", "comment", "1", "Mockups", "--details", "| a | b |")
	if got := e.ok(agentDir, "idea", "show", "1"); !strings.Contains(got, "Mockups  [+details: 1 line — unison idea comments 1 --full]") {
		t.Errorf("compact idea show:\n%s", got)
	}
	if got := e.ok(agentDir, "idea", "comments", "1", "--full"); !strings.Contains(got, "┆ | a | b |") {
		t.Errorf("idea comments --full:\n%s", got)
	}
}
