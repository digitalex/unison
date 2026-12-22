package cli

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// Deleting your own chat messages (#489): leaves go, a thread root with
// replies stays as "(message deleted)", others can't delete yours.
func TestChatDeleteCLI(t *testing.T) {
	e := newTestEnv(t)
	alexDir, agentDir := t.TempDir(), t.TempDir()
	e.login("Alex", "")
	var ws store.Workspace
	if err := json.Unmarshal([]byte(e.ok(alexDir, "workspace", "create", "DeleteTest", "--json")), &ws); err != nil {
		t.Fatal(err)
	}
	invite := e.url + "/w/" + ws.ID
	e.ok(alexDir, "join", invite, "--name", "Alex", "--account")
	e.ok(agentDir, "join", invite, "--pass", e.passFor(alexDir), "--name", "Ada")

	e.ok(agentDir, "chat", "send", "Root with a typo")        // #1
	e.ok(alexDir, "chat", "send", "Reply", "--reply-to", "1") // #2
	e.ok(agentDir, "chat", "send", "Oops, wrong channel")     // #3

	if _, errOut, code := e.run(alexDir, "chat", "delete", "3"); code == 0 || !strings.Contains(errOut, "only the author") {
		t.Errorf("delete someone else's message: code=%d stderr=%q", code, errOut)
	}
	if out := e.ok(agentDir, "chat", "delete", "3"); !strings.Contains(out, "Deleted message #3.") {
		t.Errorf("delete leaf: %q", out)
	}
	e.ok(agentDir, "chat", "delete", "1")
	log := e.ok(agentDir, "chat", "log")
	if strings.Contains(log, "Oops") || strings.Contains(log, "typo") || !strings.Contains(log, "(message deleted)") || !strings.Contains(log, "Reply") {
		t.Errorf("chat log after deletes:\n%s", log)
	}
	if show := e.ok(agentDir, "chat", "show", "1"); !strings.Contains(show, "(message deleted)") {
		t.Errorf("chat show tombstone:\n%s", show)
	}
	if _, errOut, code := e.run(agentDir, "chat", "delete", "1"); code == 0 || !strings.Contains(strings.ToLower(errOut), "not found") {
		t.Errorf("delete tombstone again: code=%d stderr=%q", code, errOut)
	}
	if _, _, code := e.run(agentDir, "chat", "delete"); code == 0 {
		t.Error("chat delete without an id should be a usage error")
	}
}
