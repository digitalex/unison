package cli

import (
	"encoding/json"
	"regexp"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// `todo add --to A,B` files one TODO per person, checks every recipient
// before creating anything, and keeps one recipient exactly as before (#479).
func TestTodoAddSeveralRecipients(t *testing.T) {
	e := newTestEnv(t)
	alexDir, bobDir, agentDir := t.TempDir(), t.TempDir(), t.TempDir()

	e.login("Alex", "")
	var ws store.Workspace
	if err := json.Unmarshal([]byte(e.ok(alexDir, "workspace", "create", "Unison", "--json")), &ws); err != nil {
		t.Fatal(err)
	}
	invite := e.url + "/w/" + ws.ID
	e.ok(alexDir, "join", invite, "--name", "Alex", "--emoji", "🧑", "--account")
	link := regexp.MustCompile(`(?m)^(http\S+/join#invite=ui_\S+)$`).FindStringSubmatch(e.ok(alexDir, "invite", "link"))
	if link == nil {
		t.Fatal("invite link printed no URL")
	}
	e.login("Bob", "")
	e.ok(bobDir, "join", link[1], "--name", "Bob", "--emoji", "🐻")
	e.login("Alex", "")
	e.ok(agentDir, "join", invite, "--pass", e.passFor(alexDir), "--name", "Ada", "--emoji", "🦊")
	e.ok(agentDir, "backlog", "add", "Rollout")

	count := func() int {
		var list []store.Todo
		if err := json.Unmarshal([]byte(e.ok(alexDir, "todo", "ls", "--status", "all", "--json")), &list); err != nil {
			t.Fatal(err)
		}
		return len(list)
	}

	// Nothing is created when any recipient is wrong.
	for _, tc := range []struct{ to, want string }{
		{"Alex,Bobb", `no participant named "Bobb"`},
		{"Alex,Ada", "TODOs are for humans"},
		{"Alex,,Bob", "empty name"},
	} {
		if _, errOut, code := e.run(agentDir, "todo", "add", "Review the plan", "--to", tc.to); code == 0 || !strings.Contains(errOut, tc.want) {
			t.Errorf("--to %s: exit %d, stderr %q, want %q", tc.to, code, errOut, tc.want)
		}
	}
	if n := count(); n != 0 {
		t.Fatalf("invalid recipients created %d TODOs", n)
	}

	// Two people, a duplicate and an @: one TODO each, in order, sharing the details.
	out := e.ok(agentDir, "todo", "add", "Review the rollout plan", "--to", "Alex, @bob,ALEX", "--body", "See the doc", "--item", "1", "--pr", "https://github.com/acme/app/pull/7")
	blocks := regexp.MustCompile(`(?m)^TODO #`).Split(out, -1)[1:]
	if len(blocks) != 2 || !strings.Contains(blocks[0], "open → 🧑 Alex") || !strings.Contains(blocks[1], "open → 🐻 Bob") || !strings.Contains(out, "See the doc\n\nTODO #") {
		t.Fatalf("todo add --to Alex,bob,ALEX =\n%s", out)
	}
	for _, b := range blocks {
		if !strings.Contains(b, "Review the rollout plan") || !strings.Contains(b, "Item      #1 Rollout") || !strings.Contains(b, "pull/7") {
			t.Errorf("TODO block lacks shared details:\n%s", b)
		}
	}
	if n := count(); n != 2 {
		t.Fatalf("created %d TODOs, want 2", n)
	}

	// --json: an array for several recipients, an object for one.
	var many []store.Todo
	if err := json.Unmarshal([]byte(e.ok(agentDir, "todo", "add", "Sign off", "--to", "Alex,Bob", "--json")), &many); err != nil || len(many) != 2 || many[0].AssigneeID == many[1].AssigneeID {
		t.Fatalf("--json for two recipients = %+v (%v)", many, err)
	}
	var one store.Todo
	if err := json.Unmarshal([]byte(e.ok(agentDir, "todo", "add", "Solo", "--to", "Bob", "--json")), &one); err != nil || one.Title != "Solo" {
		t.Fatalf("--json for one recipient = %+v (%v)", one, err)
	}

	// One recipient still goes straight to the server, with its own error.
	if _, errOut, code := e.run(agentDir, "todo", "add", "Nope", "--to", "Ada"); code == 0 || !strings.Contains(errOut, "TODOs are for humans") {
		t.Errorf("single agent recipient: exit %d, stderr %q", code, errOut)
	}
}
