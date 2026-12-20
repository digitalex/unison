package store

import (
	"context"
	"reflect"
	"testing"
)

func TestPRHostsRecognition(t *testing.T) {
	hosts := PRHostsFor([]Repo{
		{URL: "https://git.corp.example/team/app.git"},
		{URL: "https://GHE.Other.Example/org/svc/"},
		{URL: "https://user@bad.example/a/b"},     // userinfo
		{URL: "https://port.example:8443/a/b"},    // port
		{URL: "https://deep.example/group/sub/x"}, // not owner/repo
		{URL: "ssh://git.example/a/b"},            // not http(s)
	})
	if !reflect.DeepEqual(hosts, PRHosts{"git.corp.example": true, "ghe.other.example": true}) {
		t.Fatalf("PRHostsFor = %v", hosts)
	}
	for host, want := range map[string]bool{
		"github.com": true, "GitHub.com": true, "acme.ghe.com": true, "git.corp.example": true,
		"ghe.com": false, "evil.com": false, "github.com.evil.com": false, "-bad.example": false, "": false,
	} {
		if got := hosts.Has(host); got != want {
			t.Errorf("Has(%q) = %v, want %v", host, got, want)
		}
	}

	for raw, want := range map[string]string{
		"https://github.com/a/b/pull/7":                     "https://github.com/a/b/pull/7",
		"https://acme.ghe.com/team/app/pull/7/files":        "https://acme.ghe.com/team/app/pull/7",
		"http://GIT.corp.example/Team/App.git/pull/9#x":     "https://git.corp.example/Team/App/pull/9",
		"https://git.corp.example/team/app/pull/3?diff=all": "https://git.corp.example/team/app/pull/3",
	} {
		ref, ok, err := ParsePRURL(raw, hosts)
		if !ok || err != nil || ref.URL() != want {
			t.Errorf("ParsePRURL(%q) = %v %v %v, want %s", raw, ref.URL(), ok, err, want)
		}
	}
	for _, raw := range []string{"https://evil.com/a/b/pull/1", "https://u@github.com/a/b/pull/1", "https://github.com:444/a/b/pull/1", "ftp://github.com/a/b/pull/1"} {
		if _, ok, _ := ParsePRURL(raw, hosts); ok {
			t.Errorf("ParsePRURL(%q) recognised, want not", raw)
		}
	}
	for _, raw := range []string{"https://github.com/a/b/issues/1", "https://acme.ghe.com/a/b/pull/0", "https://acme.ghe.com/a/pull/1"} {
		if _, ok, err := ParsePRURL(raw, hosts); !ok || err == nil {
			t.Errorf("ParsePRURL(%q) = ok %v err %v, want a recognised host with an error", raw, ok, err)
		}
	}

	got := PRURLsIn("See https://git.corp.example/team/app/pull/7, https://evil.com/x/y/pull/1 and https://github.com/a/b/pull/2 (again https://git.corp.example/team/app/pull/7).", hosts)
	if !reflect.DeepEqual(got, []string{"https://git.corp.example/team/app/pull/7", "https://github.com/a/b/pull/2"}) {
		t.Errorf("PRURLsIn = %v", got)
	}
}

// The #480 acceptance criteria, against a workspace on an Enterprise host.
func TestEnterprisePRHostWorkspace(t *testing.T) {
	s, _ := newStore(t)
	ctx := context.Background()
	ws, _, err := s.CreateWorkspace(ctx, "Corp", "https://git.corp.example/team/app", "")
	if err != nil {
		t.Fatal(err)
	}
	a, _, _, err := s.Join(ctx, ws.ID, "Alex", "🧑")
	if err != nil {
		t.Fatal(err)
	}
	it, _, _ := s.AddItem(ctx, a, "Ship it", "", 0)

	// Closing-note detection links connected-host PRs, not unknown hosts.
	closed, _, err := s.CloseItem(ctx, a, it.ID, "Done in https://git.corp.example/team/app/pull/7 (mirror: https://evil.example/team/app/pull/7)")
	if err != nil {
		t.Fatal(err)
	}
	if len(closed.PRs) != 1 || closed.PRs[0].URL != "https://git.corp.example/team/app/pull/7" {
		t.Fatalf("PRs after close = %+v", closed.PRs)
	}

	// Search by app#7 and team/app#7 finds it with the workspace's hosts.
	hosts, err := s.WorkspacePRHosts(ctx, ws.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, q := range []string{"app#7", "team/app#7", "TEAM/APP#7"} {
		if !MatchesBacklogQueryFor(*closed, q, hosts) {
			t.Errorf("search %q missed the item", q)
		}
	}
	if MatchesBacklogQuery(*closed, "team/app#7") {
		t.Error("search without the workspace's hosts treated an Enterprise URL as a PR reference")
	}

	// TODO --pr is normalised and auto-closes from the canonical URL.
	td, _, err := s.CreateTodo(ctx, a, TodoInput{Title: "Review", AssigneeID: a.ID, PRURL: "https://git.corp.example/team/app/pull/7/files"})
	if err != nil {
		t.Fatal(err)
	}
	if td.PRURL != "https://git.corp.example/team/app/pull/7" {
		t.Fatalf("normalised pr_url = %q", td.PRURL)
	}
	if _, _, err := s.CreateTodo(ctx, a, TodoInput{Title: "Bad", AssigneeID: a.ID, PRURL: "https://git.corp.example/team/app/issues/7"}); err == nil {
		t.Error("a non-PR URL on the connected host was accepted")
	}
	other, _, err := s.CreateTodo(ctx, a, TodoInput{Title: "Elsewhere", AssigneeID: a.ID, PRURL: "https://evil.example/team/app/pull/7/files"})
	if err != nil || other.PRURL != "https://evil.example/team/app/pull/7/files" {
		t.Fatalf("unknown host pr_url = %q, %v (want kept as written)", other.PRURL, err)
	}
	evs, err := s.AutoClosePRTodos(ctx, ws.ID, "https://GIT.corp.example/team/app/pull/7", "Auto-closed: PR merged")
	if err != nil || len(evs) != 1 {
		t.Fatalf("AutoClosePRTodos = %d events, %v; want 1", len(evs), err)
	}
}
