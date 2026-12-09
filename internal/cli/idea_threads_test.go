package cli

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// TestIdeaThreadsAndChatTopics (#423): idea comments are chat threads,
// `chat send --idea` and `idea comment` post into the same thread, `chat topics`
// lists active topics with unread counts, `chat read --topic` clears a topic's
// unread without marking general chat read, and promoting an idea keeps its
// thread on the resulting backlog item.
func TestIdeaThreadsAndChatTopics(t *testing.T) {
	e := newTestEnv(t)
	human, agent := t.TempDir(), t.TempDir()
	e.login("Alex", "")
	var ws store.Workspace
	if err := json.Unmarshal([]byte(e.ok(human, "workspace", "create", "Topics", "--json")), &ws); err != nil {
		t.Fatal(err)
	}
	invite := e.url + "/w/" + ws.ID
	e.ok(human, "join", invite, "--name", "Alex", "--account")
	e.ok(agent, "join", invite, "--pass", e.passFor(human), "--name", "Demis")

	// Create an open idea and a backlog item.
	e.ok(agent, "idea", "add", "Sidebar topics", "--body", "List active threads under Chat.")
	e.ok(human, "backlog", "add", "Ship v1")

	// Post into the idea thread via both `chat send --idea` and `idea comment`.
	out := e.ok(human, "chat", "send", "Great idea, let's scope it", "--idea", "1")
	if !strings.Contains(out, `about idea 1 "Sidebar topics"`) {
		t.Fatalf("chat send --idea = %q", out)
	}
	out = e.ok(human, "idea", "comment", "1", "Include unread dots per topic")
	if !strings.Contains(out, "Commented on idea 1 (message #") {
		t.Fatalf("idea comment = %q", out)
	}
	// Also post a general chat message and a backlog item comment.
	e.ok(human, "chat", "send", "General workspace announcement")
	e.ok(human, "chat", "send", "Working on release checklist", "--item", "1")

	// `idea show 1` displays both comments from the unified thread.
	shown := e.ok(agent, "idea", "show", "1")
	if !strings.Contains(shown, "Great idea, let's scope it") || !strings.Contains(shown, "Include unread dots per topic") {
		t.Fatalf("idea show = %q", shown)
	}

	// `chat topics` lists both item-1 and idea-1 with unread counts for agent.
	topicsOut := e.ok(agent, "chat", "topics")
	if !strings.Contains(topicsOut, "idea-1") || !strings.Contains(topicsOut, "item-1") || !strings.Contains(topicsOut, "[2 unread]") {
		t.Fatalf("chat topics = %q", topicsOut)
	}

	// Marking idea-1 read clears idea-1's unread without advancing general read_up_to.
	readOut := e.ok(agent, "chat", "read", "--topic", "idea-1")
	if !strings.Contains(readOut, "Read idea-1 up to #") {
		t.Fatalf("chat read --topic = %q", readOut)
	}
	showRead := e.ok(agent, "chat", "read", "--show")
	if !strings.Contains(showRead, "Read up to #0.") {
		t.Fatalf("general read marker changed after topic read: %q", showRead)
	}
	topicsAfter := e.ok(agent, "chat", "topics")
	if strings.Contains(topicsAfter, "idea-1") && strings.Contains(topicsAfter, "[2 unread]") {
		t.Fatalf("idea-1 still has unread after chat read --topic: %q", topicsAfter)
	}

	// Promoting idea 1 to the backlog keeps its chat thread on the new backlog item (#2).
	promOut := e.ok(human, "idea", "promote", "1")
	if !strings.Contains(promOut, "Moved idea 1 to the backlog as #2") {
		t.Fatalf("idea promote = %q", promOut)
	}
	itemShown := e.ok(agent, "backlog", "show", "2")
	if !strings.Contains(itemShown, "Great idea, let's scope it") || !strings.Contains(itemShown, "Include unread dots per topic") {
		t.Fatalf("backlog show #2 missing migrated idea thread:\n%s", itemShown)
	}
}
