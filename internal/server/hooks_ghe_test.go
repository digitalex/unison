package server

import (
	"net/http"
	"testing"

	"github.com/digitalex/unison/internal/store"
)

// The webhook fallback builds the PR URL from the repository's own URL, so an
// Enterprise host is kept; full_name alone still means github.com (#480).
func TestClosedPullRequestWebhookHosts(t *testing.T) {
	for name, tc := range map[string]struct{ body, want string }{
		"html_url":   {`{"action":"closed","pull_request":{"number":7,"merged":true,"html_url":"https://git.corp.example/team/app/pull/7"}}`, "https://git.corp.example/team/app/pull/7"},
		"repo html":  {`{"action":"closed","number":7,"pull_request":{"merged":true},"repository":{"full_name":"team/app","html_url":"https://git.corp.example/team/app/"}}`, "https://git.corp.example/team/app/pull/7"},
		"full_name":  {`{"action":"closed","number":7,"pull_request":{"merged":true},"repository":{"full_name":"team/app"}}`, "https://github.com/team/app/pull/7"},
		"not closed": {`{"action":"opened","number":7,"pull_request":{},"repository":{"full_name":"team/app"}}`, ""},
	} {
		got, merged := closedPullRequestWebhook("pull_request", []byte(tc.body))
		if got != tc.want || (tc.want != "" && !merged) {
			t.Errorf("%s: closedPullRequestWebhook = %q %v, want %q", name, got, merged, tc.want)
		}
	}
}

// End to end: an Enterprise pull_request webhook auto-closes the TODO linked
// to that PR in a workspace whose repository is on the same host.
func TestEnterpriseWebhookAutoClosesTodo(t *testing.T) {
	ts, st := newServer(t)
	ctx := t.Context()
	user, _ := st.LoginWithProvider(ctx, "github", store.Profile{Subject: "alex", Name: "Alex"})
	ws, _, _ := st.CreateWorkspaceFor(ctx, user.ID, "Corp", "https://acme.ghe.com/team/app", "")
	alex, tok, _, _, _ := st.JoinAsUser(ctx, ws.ID, user.ID, "Alex", "🧑")
	api := ts.URL + "/api/workspaces/" + ws.ID

	status, td := call(t, "POST", api+"/todos", tok, `{"title":"Review","assignee_id":`+itoa(alex.ID)+`,"pr_url":"https://acme.ghe.com/team/app/pull/7/files"}`)
	if status != http.StatusCreated || td["pr_url"] != "https://acme.ghe.com/team/app/pull/7" {
		t.Fatalf("POST /todos = %d %v", status, td)
	}
	_, hook := call(t, "POST", api+"/webhooks", tok, `{"name":"GitHub"}`)
	payload := []byte(`{"action":"closed","number":7,"pull_request":{"number":7,"merged":true,"html_url":"https://acme.ghe.com/team/app/pull/7"}}`)
	if code := postHook(t, hook["url"].(string), payload, map[string]string{"Content-Type": "application/json", "X-GitHub-Event": "pull_request"}); code != http.StatusAccepted {
		t.Fatalf("postHook = %d", code)
	}
	if _, done := callList(t, api+"/todos?status=done", tok); len(done) != 1 || done[0]["done_note"] != "Auto-closed: PR merged" {
		t.Fatalf("done TODOs = %v", done)
	}

	// Backlog search understands the Enterprise PR reference.
	_, item := call(t, "POST", api+"/backlog", tok, `{"title":"Ship it"}`)
	id := itoa(int64(item["id"].(float64)))
	call(t, "POST", api+"/backlog/"+id+"/close", tok, `{"note":"Done in https://acme.ghe.com/team/app/pull/7"}`)
	for _, q := range []string{"app%237", "team%2Fapp%237"} {
		if _, found := callList(t, api+"/backlog?status=all&q="+q, tok); len(found) != 1 {
			t.Errorf("search %s found %d items, want 1", q, len(found))
		}
	}
}
