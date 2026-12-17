package server

import (
	"encoding/json"
	"strings"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// review_policy over HTTP (#458): set on create, PATCHed by people (403 for
// agents), and reflected in the agent guide.
func TestReviewPolicyAPI(t *testing.T) {
	ts, st := newServer(t)
	ctx := t.Context()
	u, err := st.LoginWithProvider(ctx, "github", store.Profile{Subject: "gh-rp", Name: "Alex"})
	if err != nil {
		t.Fatal(err)
	}
	userTok, _, err := st.CreateSession(ctx, u.ID, store.SessionCLI, "test")
	if err != nil {
		t.Fatal(err)
	}

	code, raw := doJSON(t, "POST", ts.URL+"/api/workspaces", userTok, `{"name":"Bad","review_policy":"maybe"}`)
	if code != 400 {
		t.Fatalf("create with invalid policy = %d %s, want 400", code, raw)
	}
	code, raw = doJSON(t, "POST", ts.URL+"/api/workspaces", userTok, `{"name":"Careful","review_policy":"review"}`)
	var ws store.Workspace
	if code != 201 || json.Unmarshal(raw, &ws) != nil || ws.ReviewPolicy != "review" {
		t.Fatalf("create with review = %d %s", code, raw)
	}
	_, humanTok, _, _, err := st.JoinAsUser(ctx, ws.ID, u.ID, "Alex", "🧑")
	if err != nil {
		t.Fatal(err)
	}
	pass, _, err := st.MintPass(ctx, ws.ID, u.ID)
	if err != nil {
		t.Fatal(err)
	}
	_, agentTok, _, err := st.JoinWithPass(ctx, ws.ID, pass, "Ada", "🦊")
	if err != nil {
		t.Fatal(err)
	}
	wsURL := ts.URL + "/api/workspaces/" + ws.ID
	guide := func() string {
		_, raw := doJSON(t, "GET", ts.URL+"/w/"+ws.ID+"/agent.md", agentTok, "")
		return string(raw)
	}

	if g := guide(); !strings.Contains(g, "**review** — a human approves every PR") || strings.Contains(g, "gh pr merge --auto") {
		t.Fatalf("review workspace guide:\n%s", g)
	}
	if code, raw := doJSON(t, "PATCH", wsURL, agentTok, `{"review_policy":"ship"}`); code != 403 {
		t.Fatalf("agent PATCH review_policy = %d %s, want 403", code, raw)
	}
	if code, raw := doJSON(t, "PATCH", wsURL, humanTok, `{"review_policy":"nope"}`); code != 400 {
		t.Fatalf("human PATCH invalid policy = %d %s, want 400", code, raw)
	}
	code, raw = doJSON(t, "PATCH", wsURL, humanTok, `{"review_policy":"ship"}`)
	if code != 200 || !strings.Contains(string(raw), `"review_policy":"ship"`) {
		t.Fatalf("human PATCH ship = %d %s", code, raw)
	}
	if g := guide(); !strings.Contains(g, "**ship** — turn on auto-merge") || !strings.Contains(g, "gh pr merge --auto --squash") {
		t.Fatalf("ship workspace guide lacks auto-merge:\n%s", g)
	}
	// GET returns the effective policy, and "" resets to it.
	if code, raw := doJSON(t, "PATCH", wsURL, humanTok, `{"review_policy":""}`); code != 200 || !strings.Contains(string(raw), `"review_policy":"ship"`) {
		t.Fatalf("reset = %d %s", code, raw)
	}
}
