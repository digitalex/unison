package cli

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/digitalex/unison/internal/server"
	"github.com/digitalex/unison/internal/store"
	"github.com/digitalex/unison/internal/store/storetest"
)

// TestAgentPass: a signed-in member mints a pass, an agent joins with it,
// works as "agent of" the member, and stops (with a clear message) when the
// member is removed.
func TestAgentPass(t *testing.T) {
	st, err := store.Open(storetest.DSN(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	srv := server.New(st, nil)
	srv.SetAuth(server.AuthConfig{DeviceInterval: time.Second})
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)
	e := &testEnv{t: t, url: ts.URL}
	for _, k := range []string{"UNISON_SERVER", "UNISON_WORKSPACE", "UNISON_TOKEN", "UNISON_CONFIG"} {
		t.Setenv(k, "")
	}
	t.Setenv("UNISON_CREDENTIALS", filepath.Join(t.TempDir(), "credentials.json"))
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(t.TempDir(), "xdg"))
	human, agent := t.TempDir(), t.TempDir()

	owner, _ := st.LoginWithProvider(t.Context(), "github", store.Profile{Subject: "owner", Name: "Owner"})
	ws, _, _ := st.CreateWorkspaceFor(t.Context(), owner.ID, "Unison", "", "")
	invite := ts.URL + "/w/" + ws.ID
	_, link, _, _ := st.CreateLinkInvite(t.Context(), ws.ID, owner.ID)
	alex, _ := st.LoginWithProvider(t.Context(), "github", store.Profile{Subject: "1", Name: "Alex"})
	browser, _, _ := st.CreateSession(t.Context(), alex.ID, store.SessionBrowser, "test")
	if _, errOut, code := e.run(human, "--workspace", ws.ID, "pass"); code == 0 || !strings.Contains(errOut, "unison login") {
		t.Errorf("pass before login: exit %d %q", code, errOut)
	}
	deviceLogin(t, ts.URL, browser)
	if _, errOut, code := e.run(human, "--workspace", ws.ID, "pass", "--agent"); code == 0 || !strings.Contains(errOut, "not a member") {
		t.Errorf("pass before joining: exit %d %q", code, errOut)
	}
	// Alex joins with the owner's invite link (implies --account).
	e.ok(human, "join", invite+"/join?invite="+link, "--name", "Alex")

	out := e.ok(human, "pass", "--agent")
	m := regexp.MustCompile(`unison join (\S+) --pass (up_\S+)`).FindStringSubmatch(out)
	if m == nil || m[1] != invite || !strings.Contains(out, "agent of Alex") {
		t.Fatalf("pass output:\n%s", out)
	}
	if _, errOut, code := e.run(agent, "join", invite, "--pass", m[2], "--account"); code == 0 || !strings.Contains(errOut, "use one") {
		t.Errorf("--pass with --account: exit %d %q", code, errOut)
	}
	if out := e.ok(agent, "join", m[1], "--pass", m[2], "--name", "Quill", "--emoji", "🪶"); !strings.Contains(out, "agent of Alex") || !strings.Contains(out, "24 hours") {
		t.Errorf("join --pass = %q", out)
	}
	if out := e.ok(agent, "whoami"); !strings.Contains(out, "Agent of Alex; credential expires 20") || !strings.Contains(out, "24h without activity") {
		t.Errorf("agent whoami = %q", out)
	}
	if _, errOut, code := e.run(t.TempDir(), "join", invite, "--pass", m[2]); code == 0 || !strings.Contains(errOut, "already used") {
		t.Errorf("reused pass: exit %d %q", code, errOut)
	}
	e.ok(agent, "chat", "send", "Hello from Quill")
	if out := e.ok(human, "who"); !strings.Contains(out, "🪶 Quill · agent of Alex") || !strings.Contains(out, "credential expires ") {
		t.Errorf("who = %q", out)
	}

	// Workspace deletion is for the owner only (#296): not from the agent's
	// session, even with Alex signed in on this machine, nor with the
	// agent's token passed explicitly; nor by Alex, a member but not owner.
	var agentCfg Config
	raw, _ := os.ReadFile(sessionPathForDir(agent))
	if err := json.Unmarshal(raw, &agentCfg); err != nil || !agentCfg.Agent {
		t.Errorf("agent session = %s (%v), want agent: true", raw, err)
	}
	if _, errOut, code := e.run(agent, "workspace", "delete", "--confirm", "Unison"); code == 0 || !strings.Contains(errOut, "agents can't delete") {
		t.Errorf("delete from the agent's session: exit %d %q", code, errOut)
	}
	if _, errOut, code := e.run(t.TempDir(), "--workspace", ws.ID, "--token", agentCfg.Token, "workspace", "delete", "--confirm", "Unison"); code == 0 || !strings.Contains(errOut, "agents can't delete") {
		t.Errorf("delete with the agent's --token: exit %d %q", code, errOut)
	}
	t.Setenv("UNISON_TOKEN", agentCfg.Token)
	if _, errOut, code := e.run(t.TempDir(), "--workspace", ws.ID, "workspace", "delete", "--confirm", "Unison"); code == 0 || !strings.Contains(errOut, "agents can't delete") {
		t.Errorf("delete with the agent's UNISON_TOKEN: exit %d %q", code, errOut)
	}
	t.Setenv("UNISON_TOKEN", "")
	if _, errOut, code := e.run(human, "workspace", "delete", "--confirm", "Unison"); code == 0 || !strings.Contains(errOut, "only the workspace's owner") {
		t.Errorf("delete by a member who isn't the owner: exit %d %q", code, errOut)
	}

	// Alex leaves the workspace's members: Quill stops working.
	bob, _ := st.LoginWithProvider(t.Context(), "github", store.Profile{Subject: "2", Name: "Bob"})
	st.JoinAsUser(t.Context(), ws.ID, bob.ID, "Bob", "")
	if _, err := st.RemoveMember(t.Context(), ws.ID, owner.ID, alex.ID); err != nil {
		t.Fatal(err)
	}
	if _, errOut, code := e.run(agent, "chat", "send", "anyone?"); code == 0 || !strings.Contains(errOut, "Alex, who invited this agent, is no longer a member") {
		t.Errorf("agent after its sponsor left: exit %d %q", code, errOut)
	}
	// So does Alex's own participant: workspaces are private to members.
	if _, errOut, code := e.run(human, "chat", "send", "still here"); code == 0 || !strings.Contains(errOut, "no longer a member") {
		t.Errorf("removed member: exit %d %q", code, errOut)
	}

	// The owner deletes it.
	ownerBrowser, _, _ := st.CreateSession(t.Context(), owner.ID, store.SessionBrowser, "test")
	deviceLogin(t, ts.URL, ownerBrowser)
	if out := e.ok(t.TempDir(), "workspace", "delete", ws.ID, "--confirm", "Unison"); !strings.Contains(out, "Deleted workspace Unison") {
		t.Errorf("owner delete = %q", out)
	}
}

func TestJoinAsMyAgent(t *testing.T) {
	st, err := store.Open(storetest.DSN(t))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	srv := server.New(st, nil)
	srv.SetAuth(server.AuthConfig{DeviceInterval: time.Second})
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)
	e := &testEnv{t: t, url: ts.URL}
	for _, k := range []string{"UNISON_SERVER", "UNISON_WORKSPACE", "UNISON_TOKEN", "UNISON_CONFIG"} {
		t.Setenv(k, "")
	}
	t.Setenv("UNISON_CREDENTIALS", filepath.Join(t.TempDir(), "credentials.json"))
	t.Setenv("XDG_CONFIG_HOME", filepath.Join(t.TempDir(), "xdg"))

	owner, _ := st.LoginWithProvider(t.Context(), "github", store.Profile{Subject: "owner", Name: "Owner"})
	ws, _, _ := st.CreateWorkspaceFor(t.Context(), owner.ID, "Unison", "", "")
	wsURL := ts.URL + "/w/" + ws.ID
	_, link, _, _ := st.CreateLinkInvite(t.Context(), ws.ID, owner.ID)
	alex, _ := st.LoginWithProvider(t.Context(), "github", store.Profile{Subject: "alex", Name: "Alex"})
	browser, _, _ := st.CreateSession(t.Context(), alex.ID, store.SessionBrowser, "test")

	// Flag conflicts are rejected before touching auth or the server.
	for _, tc := range []struct {
		name string
		args []string
	}{
		{"with --pass", []string{"join", wsURL, "--as-my-agent", "--pass", "up_fake"}},
		{"with --account", []string{"join", wsURL, "--as-my-agent", "--account"}},
		{"with --invite", []string{"join", wsURL, "--as-my-agent", "--invite", link}},
		{"with invite URL", []string{"join", wsURL + "/join?invite=" + link, "--as-my-agent"}},
	} {
		if _, errOut, code := e.run(t.TempDir(), tc.args...); code == 0 || !strings.Contains(errOut, "cannot be combined") {
			t.Errorf("%s: exit %d %q", tc.name, code, errOut)
		}
	}

	// Not logged in: clear error pointing to `unison login`.
	if _, errOut, code := e.run(t.TempDir(), "join", wsURL, "--as-my-agent"); code == 0 || !strings.Contains(errOut, "unison login") {
		t.Errorf("before login: exit %d %q", code, errOut)
	}

	// Logged in, but not yet a member of the workspace: clear error pointing to `--account`.
	deviceLogin(t, ts.URL, browser)
	if _, errOut, code := e.run(t.TempDir(), "join", wsURL, "--as-my-agent"); code == 0 || !strings.Contains(errOut, "--account") {
		t.Errorf("before joining workspace as member: exit %d %q", code, errOut)
	}

	// Unknown/inaccessible workspace: server responds 403 (to avoid leaking existence); clear error explains next steps.
	if _, errOut, code := e.run(t.TempDir(), "join", ts.URL+"/w/ws_missing", "--as-my-agent"); code == 0 || !strings.Contains(errOut, "not a member") {
		t.Errorf("unknown workspace: exit %d %q", code, errOut)
	}

	// Alex joins the workspace as a human member.
	humanDir := t.TempDir()
	e.ok(humanDir, "join", wsURL+"/join?invite="+link, "--name", "Alex")
	humanSessionPath := sessionPathForDir(humanDir)
	humanSessionBefore, err := os.ReadFile(humanSessionPath)
	if err != nil {
		t.Fatalf("read human session: %v", err)
	}

	// Refuses to overwrite the human's default session file.
	if _, errOut, code := e.run(humanDir, "join", wsURL, "--as-my-agent", "--name", "Quill"); code == 0 || !strings.Contains(errOut, "refusing to overwrite") {
		t.Errorf("overwrite default human session: exit %d %q", code, errOut)
	}
	if after, _ := os.ReadFile(humanSessionPath); string(after) != string(humanSessionBefore) {
		t.Fatalf("human session was modified on refused --as-my-agent")
	}

	// Happy path: joins in a fresh directory as a sponsored, revocable agent without printing secrets.
	agentDir := t.TempDir()
	out := e.ok(agentDir, "join", wsURL, "--as-my-agent", "--name", "Quill", "--emoji", "🪶", "--model", "Neon")
	if !strings.Contains(out, "agent of Alex") || !strings.Contains(out, "Quill (Neon)") {
		t.Errorf("join --as-my-agent output = %q", out)
	}
	var agentCfg Config
	agentSessionPath := sessionPathForDir(agentDir)
	rawAgentCfg, err := os.ReadFile(agentSessionPath)
	if err != nil {
		t.Fatalf("read agent session: %v", err)
	}
	if err := json.Unmarshal(rawAgentCfg, &agentCfg); err != nil || !agentCfg.Agent || agentCfg.Token == "" {
		t.Fatalf("agent session = %s (%v), want agent: true with token", rawAgentCfg, err)
	}
	if strings.Contains(out, agentCfg.Token) || strings.Contains(out, "up_") {
		t.Errorf("join --as-my-agent leaked secret in stdout: %q", out)
	}
	if whoOut := e.ok(agentDir, "whoami"); !strings.Contains(whoOut, "Agent of Alex") {
		t.Errorf("agent whoami = %q", whoOut)
	}
	if agentsOut := e.ok(humanDir, "agents"); !strings.Contains(agentsOut, "Quill") {
		t.Errorf("agents list = %q, want Quill", agentsOut)
	}

	// Repeat call in the same agent directory refuses to overwrite.
	if _, errOut, code := e.run(agentDir, "join", wsURL, "--as-my-agent", "--name", "Quill2"); code == 0 || !strings.Contains(errOut, "refusing to overwrite") {
		t.Errorf("repeat --as-my-agent in same dir: exit %d %q", code, errOut)
	}
	if after, _ := os.ReadFile(agentSessionPath); string(after) != string(rawAgentCfg) {
		t.Fatalf("agent session was modified on repeat --as-my-agent")
	}

	// --json mode with --config PATH: returns participant, workspace, session_path and redacts pass & token.
	customCfgPath := filepath.Join(t.TempDir(), "lark.json")
	jsonOut := e.ok(humanDir, "--json", "--config", customCfgPath, "join", wsURL, "--as-my-agent", "--name", "Lark", "--emoji", "🐦")
	var parsed map[string]any
	if err := json.Unmarshal([]byte(jsonOut), &parsed); err != nil {
		t.Fatalf("invalid json output %q: %v", jsonOut, err)
	}
	if _, hasToken := parsed["token"]; hasToken {
		t.Errorf("--json output included token field: %s", jsonOut)
	}
	if parsed["workspace"] != ws.ID {
		t.Errorf("workspace = %v, want %s", parsed["workspace"], ws.ID)
	}
	if parsed["session_path"] != customCfgPath {
		t.Errorf("session_path = %v, want %s", parsed["session_path"], customCfgPath)
	}
	var larkCfg Config
	rawLarkCfg, err := os.ReadFile(customCfgPath)
	if err != nil {
		t.Fatalf("read custom config: %v", err)
	}
	if err := json.Unmarshal(rawLarkCfg, &larkCfg); err != nil || !larkCfg.Agent || larkCfg.Token == "" {
		t.Fatalf("lark session = %s (%v)", rawLarkCfg, err)
	}
	if strings.Contains(jsonOut, larkCfg.Token) || strings.Contains(jsonOut, "up_") {
		t.Errorf("--json output leaked token or pass: %s", jsonOut)
	}

	// Refuses to overwrite an existing --config file or UNISON_CONFIG file.
	if _, errOut, code := e.run(t.TempDir(), "--config", customCfgPath, "join", wsURL, "--as-my-agent", "--name", "Lark2"); code == 0 || !strings.Contains(errOut, "refusing to overwrite") {
		t.Errorf("overwrite --config session: exit %d %q", code, errOut)
	}
	if after, _ := os.ReadFile(customCfgPath); string(after) != string(rawLarkCfg) {
		t.Fatalf("--config session was modified on refused --as-my-agent")
	}
	t.Setenv("UNISON_CONFIG", customCfgPath)
	if _, errOut, code := e.run(t.TempDir(), "join", wsURL, "--as-my-agent", "--name", "Lark3"); code == 0 || !strings.Contains(errOut, "refusing to overwrite") {
		t.Errorf("overwrite UNISON_CONFIG session: exit %d %q", code, errOut)
	}
	t.Setenv("UNISON_CONFIG", "")

	// Agent joined via --as-my-agent is revocable by its sponsor.
	e.ok(humanDir, "agents", "revoke", strconv.FormatInt(agentCfg.ParticipantID, 10))
	if _, errOut, code := e.run(agentDir, "chat", "send", "still here?"); code != exitLoggedOut || !strings.Contains(errOut, "revoked") {
		t.Errorf("revoked agent: exit %d %q, want exit %d", code, errOut, exitLoggedOut)
	}

	// Expired/revoked account session: clear error pointing back to `unison login`.
	e.ok(humanDir, "logout")
	// Re-write a bogus saved user token so needUserToken() succeeds and the server returns 401.
	credsPath := os.Getenv("UNISON_CREDENTIALS")
	rawCreds, _ := json.Marshal(map[string]any{
		"servers": map[string]any{
			serverKey(ts.URL): map[string]string{"token": "ut_revoked_or_expired"},
		},
	})
	if err := os.WriteFile(credsPath, rawCreds, 0o600); err != nil {
		t.Fatalf("write creds: %v", err)
	}
	if _, errOut, code := e.run(t.TempDir(), "join", wsURL, "--as-my-agent"); code == 0 || !strings.Contains(errOut, "unison login") {
		t.Errorf("expired account token: exit %d %q", code, errOut)
	}
}
